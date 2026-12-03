//! Where the real-file tests find their sample folders. A folder variable
//! that is not set (or names no folder) is noted and its test passes, so
//! `cargo test` runs anywhere; with `LOPSY_REQUIRE_SAMPLES=1` it is a
//! failure instead, so a local gate that means to decode real files cannot
//! pass on an empty run.
#![allow(dead_code)]

use std::ffi::OsString;

/// Whether a missing sample folder fails the test (`LOPSY_REQUIRE_SAMPLES=1`).
pub fn required() -> bool {
    std::env::var_os("LOPSY_REQUIRE_SAMPLES").is_some_and(|v| v == "1")
}

/// The folder `var` names, or `None` (noted) when it is not set or not a
/// folder. Panics instead when samples are required.
pub fn var_os(var: &str) -> Option<OsString> {
    let value = std::env::var_os(var).filter(|v| std::path::Path::new(v).is_dir());
    if value.is_none() {
        assert!(!required(), "{var} names no sample folder, and LOPSY_REQUIRE_SAMPLES=1");
        println!("{var} is not set to a folder: skipped");
    }
    value
}

/// [`var_os`] as a `String`, for the tests that read it as one.
pub fn var(var: &str) -> Result<String, std::env::VarError> {
    match var_os(var) {
        Some(v) => v.into_string().map_err(std::env::VarError::NotUnicode),
        None => Err(std::env::VarError::NotPresent),
    }
}
