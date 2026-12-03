//! Bounds-checked reads from a profile's bytes. Every read returns a
//! sentence instead of panicking, so a damaged or hostile file is refused
//! with a reason.

/// A view of the profile's bytes (already cut to the header's size).
#[derive(Clone, Copy)]
pub(crate) struct Bytes<'a> {
    data: &'a [u8],
}

impl<'a> Bytes<'a> {
    pub(crate) fn new(data: &'a [u8]) -> Self {
        Self { data }
    }

    pub(crate) fn len(&self) -> usize {
        self.data.len()
    }

    /// `len` bytes at `at`, or a sentence when they run past the end.
    pub(crate) fn slice(&self, at: usize, len: usize) -> Result<&'a [u8], String> {
        let end = at.checked_add(len).ok_or_else(|| "A size in the profile is too large to be real.".to_string())?;
        self.data.get(at..end).ok_or_else(|| format!("The profile ends early: {len} bytes at {at} run past its {} bytes.", self.data.len()))
    }

    pub(crate) fn u8_at(&self, at: usize) -> Result<u8, String> {
        Ok(self.slice(at, 1)?[0])
    }

    pub(crate) fn u16_at(&self, at: usize) -> Result<u16, String> {
        let b = self.slice(at, 2)?;
        Ok(u16::from_be_bytes([b[0], b[1]]))
    }

    pub(crate) fn u32_at(&self, at: usize) -> Result<u32, String> {
        let b = self.slice(at, 4)?;
        Ok(u32::from_be_bytes([b[0], b[1], b[2], b[3]]))
    }

    /// An s15Fixed16Number: a signed 32-bit value over 65536. Always finite.
    pub(crate) fn s15_at(&self, at: usize) -> Result<f64, String> {
        Ok(self.u32_at(at)? as i32 as f64 / 65536.0)
    }

    /// A four-character signature.
    pub(crate) fn sig_at(&self, at: usize) -> Result<[u8; 4], String> {
        let b = self.slice(at, 4)?;
        Ok([b[0], b[1], b[2], b[3]])
    }
}

/// A signature as text for a sentence: printable ASCII, or its hex.
pub(crate) fn sig_text(sig: [u8; 4]) -> String {
    if sig.iter().all(|b| (0x20..0x7f).contains(b)) {
        String::from_utf8_lossy(&sig).trim_end().to_string()
    } else {
        format!("0x{:08x}", u32::from_be_bytes(sig))
    }
}
