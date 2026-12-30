//! Says when Claude Code or Codex is done, or asks something: the same rules as
//! `basic/src/alerts.js`. Only the end of a log that just changed is read.

use crate::chat::FOLDER;
use crate::usage::{folder_name, place, seconds, text};
use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

const TAIL: u64 = 256 * 1024;
const SHORT: f64 = 8.0; // seconds; the user is still looking at anything that took less
const QUESTIONS: [&str; 2] = ["AskUserQuestion", "ExitPlanMode"];

#[derive(Debug, PartialEq, Clone, Copy)]
enum News {
    Done,
    Asks,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Alert {
    tool: &'static str,
    asks: bool,
    title: String,
}

/// What one log says so far.
struct Turn {
    title: String,
    project: String,
    start: f64,
    last: f64,
    waiting: bool,
}

impl Turn {
    fn new() -> Self {
        Self { title: String::new(), project: String::new(), start: 0.0, last: 0.0, waiting: true }
    }

    fn read(&mut self, d: &Value) -> Option<News> {
        let kind = text(&d["type"]);
        if kind == "ai-title" {
            self.title = text(&d["aiTitle"]).chars().take(80).collect();
        }
        let time = seconds(&d["timestamp"]);
        if time == 0.0 || d["isSidechain"] == true {
            return None;
        }
        if d["payload"].is_object() {
            return self.codex(&d["payload"], time);
        }
        if let Some(name) = folder_name(&d["cwd"]) {
            self.project = name;
        }
        let parts = || d["message"]["content"].as_array().into_iter().flatten();
        if kind == "user" && d["isMeta"] != true {
            self.last = time;
            // Answers of tools are written as if the user said them.
            if !parts().any(|p| p["type"] == "tool_result") {
                self.start = time;
            }
            self.waiting = false;
        }
        if kind != "assistant" {
            return None;
        }
        self.last = time;
        if parts().any(|p| p["type"] == "tool_use" && QUESTIONS.contains(&text(&p["name"]))) {
            return self.stop(News::Asks);
        }
        if d["message"]["stop_reason"] == "end_turn" { self.stop(News::Done) } else { None }
    }

    fn codex(&mut self, p: &Value, time: f64) -> Option<News> {
        if let Some(name) = folder_name(&p["cwd"]) {
            self.project = name;
        }
        self.last = time;
        match text(&p["type"]) {
            "user_message" => {
                self.start = time;
                self.waiting = false;
                None
            }
            "task_complete" => self.stop(News::Done),
            _ => None,
        }
    }

    fn stop(&mut self, news: News) -> Option<News> {
        let was = std::mem::replace(&mut self.waiting, true);
        (!was && (news == News::Asks || self.last - self.start >= SHORT)).then_some(news)
    }
}

struct Log {
    offset: u64,
    turn: Turn,
}

#[derive(Default)]
pub struct Alerts {
    logs: HashMap<PathBuf, Log>,
}

impl Alerts {
    /// The folders to watch, and whose logs are in them.
    pub fn folders(home: &Path) -> [(&'static str, PathBuf); 2] {
        [("Claude Code", place(home, "CLAUDE_CONFIG_DIR", ".claude").join("projects")), ("Codex", place(home, "CODEX_HOME", ".codex").join("sessions"))]
    }

    /// Reads what was added to a log. Anything written before `since` is no news.
    pub fn look(&mut self, tool: &'static str, file: &Path, since: f64) -> Option<Alert> {
        if file.extension().is_none_or(|e| e != "jsonl") || file.components().any(|c| c.as_os_str() == "subagents") {
            return None;
        }
        let mut source = File::open(file).ok()?;
        let size = source.metadata().ok()?.len();
        if self.logs.len() > 40 {
            self.logs.clear();
        }
        let fresh = || Log { offset: size.saturating_sub(TAIL), turn: Turn::new() };
        let log = self.logs.entry(file.to_owned()).or_insert_with(fresh);
        if size < log.offset {
            *log = fresh();
        }
        source.seek(SeekFrom::Start(log.offset)).ok()?;
        let mut data = vec![];
        source.take(size - log.offset).read_to_end(&mut data).ok()?;
        // An unfinished line is read next time.
        let end = data.iter().rposition(|&b| b == b'\n').map_or(0, |at| at + 1);
        log.offset += end as u64;
        let mut news = None;
        // The first line may be cut off.
        for entry in data[..end].split(|&b| b == b'\n').filter_map(|line| serde_json::from_slice(line).ok()) {
            if let Some(kind) = log.turn.read(&entry) {
                news = (log.turn.last >= since).then_some(kind);
            } else if !log.turn.waiting {
                news = None; // it went on working
            }
        }
        let Turn { title, project, .. } = &log.turn;
        let title = if title.is_empty() { project } else { title };
        news.filter(|_| project != FOLDER).map(|kind| Alert { tool, asks: kind == News::Asks, title: title.clone() })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    /// The same made-up logs are used by the basic version.
    #[test]
    fn knows_when_an_answer_is_finished_and_when_there_is_a_question() {
        let fixture: Value = serde_json::from_str(include_str!("../../basic/test/alerts-fixture.json")).unwrap();
        let check = |lines: &str, news: &str| {
            let mut turn = Turn::new();
            for (line, wanted) in fixture[lines].as_array().unwrap().iter().zip(fixture[news].as_array().unwrap()) {
                let got = turn.read(line).map(|n| if n == News::Done { "done" } else { "asks" });
                assert_eq!(got, wanted.as_str(), "{line}");
            }
            turn
        };
        let turn = check("lines", "news");
        assert_eq!((turn.title.as_str(), turn.project.as_str()), (text(&fixture["title"]), text(&fixture["project"])));
        check("codex", "codexNews");
    }

    #[test]
    fn tells_only_about_what_is_new() {
        let folder = std::env::temp_dir().join(format!("alerts-{}", std::process::id()));
        std::fs::create_dir_all(folder.join("subagents")).unwrap();
        let line = |kind: &str, time: &str, reason: &str| format!("{{\"type\":\"{kind}\",\"timestamp\":\"{time}\",\"cwd\":\"/work/shop\",\"message\":{{\"stop_reason\":\"{reason}\"}}}}\n");
        let all = line("user", "2026-06-10T10:00:00Z", "") + &line("assistant", "2026-06-10T10:01:00Z", "end_turn");
        let since = seconds(&"2026-06-10T10:00:30Z".into());
        let mut alerts = Alerts::default();
        let file = folder.join("one.jsonl");
        std::fs::write(&file, &all).unwrap();
        assert_eq!(alerts.look("Claude Code", &file, since + 3600.0), None);
        assert_eq!(alerts.look("Claude Code", &file, since), None, "nothing was added");
        std::fs::File::options().append(true).open(&file).unwrap().write_all(all.as_bytes()).unwrap();
        assert_eq!(alerts.look("Claude Code", &file, since), Some(Alert { tool: "Claude Code", asks: false, title: "shop".into() }));
        let helper = folder.join("subagents").join("two.jsonl");
        std::fs::write(&helper, &all).unwrap();
        assert_eq!(alerts.look("Claude Code", &helper, since), None);
        std::fs::remove_dir_all(folder).unwrap();
    }
}
