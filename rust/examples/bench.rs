// The same work as bench/history.js, so the two can be compared.
use island_core::History;
use std::hint::black_box;
use std::time::Instant;

fn main() {
    let texts: Vec<String> = (0..100).map(|i| format!("Item {i} {}", "The quick brown fox jumps. ".repeat(400))).collect();
    let median = |mut runs: Vec<f64>| {
        runs.sort_by(f64::total_cmp);
        runs[runs.len() / 2]
    };
    let mut h = History::default();
    let (mut add, mut search) = (vec![], vec![]);
    for _ in 0..200 {
        let copies = texts.clone();
        let t = Instant::now();
        for c in copies {
            black_box(h.add(c));
        }
        add.push(t.elapsed().as_secs_f64() * 1e6 / 100.0);
        let t = Instant::now();
        black_box(h.search(black_box("item 42 the")));
        search.push(t.elapsed().as_secs_f64() * 1e6);
    }
    println!("{{\"addMicros\":{:.2},\"searchMicros\":{:.1}}}", median(add), median(search));
}
