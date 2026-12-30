//! Copied pictures: turns what Windows gives into a PNG file, and back.

use island_core::Picture;
use png::{BitDepth, ColorType, Compression, Decoder, Encoder, Limits, Transformations};
use std::io::Cursor;

const MAX_SIDE: u32 = 12_000;
const MAX_BYTES: usize = 256 * 1024 * 1024;
const THUMB: u32 = 96; // the shorter side of the tiny picture for the list

/// Red, green, blue and alpha of every pixel, from the top left.
struct Pixels {
    width: u32,
    height: u32,
    data: Vec<u8>,
}

/// What was on the clipboard.
pub enum Copied {
    Png(Vec<u8>),
    Bitmap(Vec<u8>), // a "device independent bitmap", with its header
}

pub fn finish(copied: Copied) -> Option<Picture> {
    let (pixels, png) = match copied {
        Copied::Png(png) => (from_png(&png)?, Some(png)),
        Copied::Bitmap(bytes) => (from_bitmap(&bytes)?, None),
    };
    let png = match png {
        Some(png) => png,
        None => to_png(&pixels)?,
    };
    Some(Picture { thumb: to_png(&smaller(&pixels))?, png, width: pixels.width, height: pixels.height })
}

fn from_png(png: &[u8]) -> Option<Pixels> {
    let mut decoder = Decoder::new_with_limits(Cursor::new(png), Limits { bytes: MAX_BYTES });
    decoder.set_transformations(Transformations::normalize_to_color8() | Transformations::ALPHA);
    let mut reader = decoder.read_info().ok()?;
    let (width, height) = (reader.info().width, reader.info().height);
    if width.max(height) > MAX_SIDE {
        return None;
    }
    let mut data = vec![0; reader.output_buffer_size().filter(|&size| size <= MAX_BYTES)?];
    let info = reader.next_frame(&mut data).ok()?;
    data.truncate(info.buffer_size());
    match info.color_type {
        ColorType::Rgba => {}
        ColorType::GrayscaleAlpha => data = data.chunks_exact(2).flat_map(|p| [p[0], p[0], p[0], p[1]]).collect(),
        _ => return None,
    }
    Some(Pixels { width, height, data })
}

fn to_png(pixels: &Pixels) -> Option<Vec<u8>> {
    let mut png = vec![];
    let mut encoder = Encoder::new(&mut png, pixels.width, pixels.height);
    encoder.set_color(ColorType::Rgba);
    encoder.set_depth(BitDepth::Eight);
    encoder.set_compression(Compression::Fast);
    let mut writer = encoder.write_header().ok()?;
    writer.write_image_data(&pixels.data).ok()?;
    writer.finish().ok()?;
    Some(png)
}

fn number(bytes: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_le_bytes(bytes.get(at..at + 4)?.try_into().ok()?))
}

/// Screenshots come as plain pixels of 24 or 32 bits, which is all that is read here.
fn from_bitmap(bytes: &[u8]) -> Option<Pixels> {
    const FIELDS: u32 = 3;
    let header = number(bytes, 0)? as usize;
    let (width, tall) = (number(bytes, 4)?, number(bytes, 8)? as i32);
    let (bits, kind) = (number(bytes, 12)? >> 16, number(bytes, 16)?);
    let height = tall.unsigned_abs();
    if header < 40 || !(1..=MAX_SIDE).contains(&width) || !(1..=MAX_SIDE).contains(&height) || !matches!((bits, kind), (24 | 32, 0) | (32, FIELDS)) {
        return None;
    }
    // Where each colour is. The usual order is blue, green, red.
    let mut places = [2, 1, 0];
    let mut start = header;
    if kind == FIELDS {
        for (i, place) in places.iter_mut().enumerate() {
            *place = match number(bytes, 40 + i * 4)? {
                0xff => 0,
                0xff00 => 1,
                0xff_0000 => 2,
                0xff00_0000 => 3,
                _ => return None,
            };
        }
        if header == 40 {
            start += 12;
        }
    }
    let step = bits as usize / 8;
    let line = (width as usize * step).next_multiple_of(4);
    let rows = bytes.get(start..start + line * height as usize)?;
    let mut data = Vec::with_capacity(width as usize * height as usize * 4);
    for y in 0..height as usize {
        let y = if tall > 0 { height as usize - 1 - y } else { y };
        // The fourth byte is often left empty, so the picture is always taken as solid.
        for p in rows[y * line..][..width as usize * step].chunks_exact(step) {
            data.extend([p[places[0]], p[places[1]], p[places[2]], 255]);
        }
    }
    Some(Pixels { width, height, data })
}

/// As plain pixels, for apps that do not know PNG files, such as Paint.
pub fn to_bitmap(png: &[u8]) -> Option<Vec<u8>> {
    let Pixels { width, height, data } = from_png(png)?;
    let mut out = Vec::with_capacity(40 + data.len());
    for value in [40, width, height, 1 | 32 << 16, 0, data.len() as u32, 0, 0, 0, 0] {
        out.extend(value.to_le_bytes());
    }
    for row in data.chunks_exact(width as usize * 4).rev() {
        out.extend(row.chunks_exact(4).flat_map(|p| [p[2], p[1], p[0], p[3]]));
    }
    Some(out)
}

/// Every new pixel is the middle of those it stands for.
fn smaller(from: &Pixels) -> Pixels {
    let shrink = (f64::from(THUMB) / f64::from(from.width.min(from.height))).min(1.0);
    let size = |v: u32| ((f64::from(v) * shrink).round() as u32).max(1);
    let (width, height) = (size(from.width), size(from.height));
    let mut data = Vec::with_capacity((width * height * 4) as usize);
    let part = |at: u32, of: u32, all: u32| {
        let start = (u64::from(at) * u64::from(all) / u64::from(of)) as usize;
        start..((u64::from(at + 1) * u64::from(all) / u64::from(of)) as usize).max(start + 1)
    };
    for y in 0..height {
        for x in 0..width {
            let mut sum = [0u64; 4];
            let mut count = 0;
            for sy in part(y, height, from.height) {
                for sx in part(x, width, from.width) {
                    let at = (sy * from.width as usize + sx) * 4;
                    for (sum, &v) in sum.iter_mut().zip(&from.data[at..at + 4]) {
                        *sum += u64::from(v);
                    }
                    count += 1;
                }
            }
            data.extend(sum.map(|v| (v / count) as u8));
        }
    }
    Pixels { width, height, data }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_picture_survives_the_way_there_and_back() {
        let (width, height) = (300u32, 200u32);
        let data: Vec<u8> = (0..width * height).flat_map(|i| [(i % 256) as u8, (i / width) as u8, 7, 255]).collect();
        let png = to_png(&Pixels { width, height, data: data.clone() }).unwrap();
        let bitmap = to_bitmap(&png).unwrap();
        assert_eq!(from_bitmap(&bitmap).unwrap().data, data);
        let picture = finish(Copied::Bitmap(bitmap)).unwrap();
        assert_eq!((picture.width, picture.height), (width, height));
        assert_eq!(from_png(&picture.png).unwrap().data, data);
        let thumb = from_png(&picture.thumb).unwrap();
        assert_eq!((thumb.width, thumb.height), (144, 96));
        assert!(finish(Copied::Png(vec![1, 2, 3])).is_none());
        assert!(finish(Copied::Bitmap(vec![40, 0, 0, 0, 255, 255, 255, 255])).is_none());
    }

    #[test]
    fn understands_24_bits_and_other_orders() {
        let header = |bits: u32, kind: u32, height: i32| [40u32, 1, height as u32, 1 | bits << 16, kind, 0, 0, 0, 0, 0].into_iter().flat_map(u32::to_le_bytes);
        let small: Vec<u8> = header(24, 0, 2).chain([1, 2, 3, 0, 4, 5, 6, 0]).collect();
        assert_eq!(from_bitmap(&small).unwrap().data, [6, 5, 4, 255, 3, 2, 1, 255]);
        let masks = [0xffu32, 0xff00, 0xff_0000].into_iter().flat_map(u32::to_le_bytes);
        let other: Vec<u8> = header(32, 3, -1).chain(masks).chain([1, 2, 3, 0]).collect();
        assert_eq!(from_bitmap(&other).unwrap().data, [1, 2, 3, 255]);
    }
}
