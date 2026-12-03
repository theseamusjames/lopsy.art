//! Shared by the native GPU test binaries (`render`, `tiles`, `golden`,
//! `hdr`, `frame`), through `#[path = "support/gpu.rs"] mod gpu;`.
//!
//! A machine without a GPU adapter skips their tests: each returns early
//! and passes. `LOPSY_REQUIRE_GPU=1` turns a missing adapter into a failure
//! instead, for a run that must prove the shaders match their references.
//! Either way the binary says at exit how many of its tests ran on a GPU,
//! so a run that skipped everything cannot pass for one that ran.

use std::collections::HashSet;
use std::sync::{Mutex, Once};

static TESTS: Mutex<Option<HashSet<String>>> = Mutex::new(None);
static REPORT: Once = Once::new();

extern "C" {
    fn atexit(callback: extern "C" fn()) -> i32;
}

extern "C" fn report() {
    let n = TESTS.lock().map_or(0, |t| t.as_ref().map_or(0, HashSet::len));
    eprintln!("{n} tests ran on a GPU");
}

fn report_at_exit() {
    REPORT.call_once(|| {
        // SAFETY: `report` is a plain function that lives for the whole program.
        unsafe { atexit(report) };
    });
}

/// No adapter for `what`: a failure with `LOPSY_REQUIRE_GPU=1`, otherwise
/// a skip, said on stderr.
pub fn no_adapter(what: &str, reason: &str) {
    report_at_exit();
    if std::env::var("LOPSY_REQUIRE_GPU").is_ok_and(|v| v == "1") {
        panic!("LOPSY_REQUIRE_GPU=1, and there is no GPU for {what}: {reason}");
    }
    eprintln!("skipped: no GPU for {what} ({reason})");
}

/// The running test made an engine on a GPU: counted once by its name.
pub fn on_gpu() {
    report_at_exit();
    let name = std::thread::current().name().unwrap_or("main").to_string();
    if let Ok(mut tests) = TESTS.lock() {
        tests.get_or_insert_with(HashSet::new).insert(name);
    }
}
