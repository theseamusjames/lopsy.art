//! Which free textures a texture pool keeps, decided in one place for the
//! WebGL and wgpu pools so the two reuse and destroy textures alike.
//!
//! Two rules, applied in order at the start of each `acquire`:
//!
//! 1. **Per size.** At most [`MAX_FREE_PER_SIZE`] free textures of one
//!    (width, height): the first ones in the pool's own order, so the order
//!    textures are reused in is the pool's.
//! 2. **In all.** The free textures left hold at most
//!    `max(FREE_FLOOR_TEXELS, texels in use)` texels; above that, the least
//!    recently released go first. Per size alone, a stream of distinct sizes
//!    (a document whose size changes at every step of a Straighten or
//!    Perspective drag) left two textures of each size behind for ever.
//!
//! Why this shape: in steady rendering the sizes in rotation are the ones
//! released most recently, so they survive, while a size the document has
//! left is the oldest and goes first. The bound grows with what is in use,
//! which always includes the document's composite and two scratch textures,
//! so a large photo's own scratch textures are still reused frame to frame.
//! The floor lets small documents and Lopsy's small scratch textures pool
//! freely. Counting texels rather than bytes makes both backends (always
//! float on wgpu, float or 8-bit on WebGL) decide the same way; a texture
//! of fewer channels ([`Channels`]) counts as that share of a four-channel
//! one, and only a free texture of the same channels counts as "of a size".

use crate::gpu::Channels;

/// How many free textures of one (width, height, channels) the pool keeps. Two keeps
/// a warm texture for ping-pong passes without keeping one per layer.
pub(in crate::gpu) const MAX_FREE_PER_SIZE: usize = 2;

/// The free texels a pool may always keep, whatever is in use: 64 MB of
/// `rgba16float`.
pub(in crate::gpu) const FREE_FLOOR_TEXELS: u64 = 8 * 1024 * 1024;

/// A free texture as the policy sees it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in crate::gpu) struct FreeTexture {
    /// The pool's slot for it.
    pub index: usize,
    pub width: u32,
    pub height: u32,
    pub channels: Channels,
    /// The pool's release count when it was released: larger is more recent.
    pub released: u64,
}

/// Four-channel texels' worth: `width × height`, times the share of four
/// channels the texture holds.
pub(in crate::gpu) fn texels(width: u32, height: u32, channels: Channels) -> u64 {
    u64::from(width) * u64::from(height) * u64::from(channels.count()) / 4
}

impl FreeTexture {
    fn texels(&self) -> u64 {
        texels(self.width, self.height, self.channels)
    }

    fn kind(&self) -> (u32, u32, Channels) {
        (self.width, self.height, self.channels)
    }
}

/// The slots of the free textures to destroy. `free` is in the pool's slot
/// order; `in_use_texels` is [`texels`] summed over the textures in use.
pub(in crate::gpu) fn free_textures_to_destroy(free: &[FreeTexture], in_use_texels: u64) -> Vec<usize> {
    let mut destroy = Vec::new();
    if free.is_empty() {
        return destroy;
    }
    // Free textures are few (a handful of sizes, two each), so counting by
    // a scan of those kept is cheaper than a hash map on every acquire.
    let mut kept: Vec<FreeTexture> = Vec::with_capacity(free.len());
    for texture in free {
        let same_size = kept.iter().filter(|k| k.kind() == texture.kind()).count();
        if same_size >= MAX_FREE_PER_SIZE {
            destroy.push(texture.index);
        } else {
            kept.push(*texture);
        }
    }

    let budget = in_use_texels.max(FREE_FLOOR_TEXELS);
    let mut free_texels: u64 = kept.iter().map(FreeTexture::texels).sum();
    if free_texels > budget {
        kept.sort_unstable_by_key(|t| t.released);
        for texture in kept {
            if free_texels <= budget {
                break;
            }
            free_texels -= texture.texels();
            destroy.push(texture.index);
        }
    }
    destroy
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A free 2048-wide texture `height` tall in slot `index`, released at `released`.
    fn wide(index: usize, height: u32, released: u64) -> FreeTexture {
        FreeTexture { index, width: 2048, height, channels: Channels::Rgba, released }
    }

    fn kept_texels(free: &[FreeTexture], destroyed: &[usize]) -> u64 {
        free.iter().filter(|t| !destroyed.contains(&t.index)).map(FreeTexture::texels).sum()
    }

    #[test]
    fn nothing_is_destroyed_under_the_floor() {
        let free: Vec<_> = (0..8).map(|i| FreeTexture { index: i, width: 512, height: 512 + i as u32, channels: Channels::Rgba, released: i as u64 }).collect();
        assert!(free.iter().map(FreeTexture::texels).sum::<u64>() <= FREE_FLOOR_TEXELS);
        assert!(free_textures_to_destroy(&free, 0).is_empty());
    }

    #[test]
    fn a_stream_of_distinct_sizes_is_bounded() {
        // Sixty sizes left behind, two of each, with one 2048 × 1400 in use.
        let in_use = texels(2048, 1400, Channels::Rgba);
        let free: Vec<_> = (0..120).map(|i| wide(i, 1300 + (i / 2) as u32, i as u64 + 1)).collect();
        let destroyed = free_textures_to_destroy(&free, in_use);
        let kept = kept_texels(&free, &destroyed);
        assert!(kept <= FREE_FLOOR_TEXELS.max(in_use), "kept {kept} texels");
        assert!(free.len() - destroyed.len() <= 4, "kept {} textures", free.len() - destroyed.len());
    }

    #[test]
    fn the_most_recently_released_survive() {
        // Slots in an order unrelated to release order.
        let releases = [7u64, 2, 9, 4, 1, 8, 3, 6, 5, 10];
        let free: Vec<_> = releases.iter().enumerate().map(|(i, &r)| wide(i, 1000 + i as u32, r)).collect();
        let destroyed = free_textures_to_destroy(&free, 0);
        assert!(!destroyed.is_empty());
        let oldest_kept = free.iter().filter(|t| !destroyed.contains(&t.index)).map(|t| t.released).min().unwrap();
        let newest_destroyed = free.iter().filter(|t| destroyed.contains(&t.index)).map(|t| t.released).max().unwrap();
        assert!(newest_destroyed < oldest_kept, "destroyed one released at {newest_destroyed}, kept one at {oldest_kept}");
        // Just enough is destroyed: putting back the newest destroyed would exceed the floor.
        let newest = free.iter().find(|t| t.released == newest_destroyed).unwrap();
        assert!(kept_texels(&free, &destroyed) + newest.texels() > FREE_FLOOR_TEXELS);
    }

    #[test]
    fn texels_in_use_raise_the_bound() {
        let free: Vec<_> = (0..6).map(|i| wide(i, 2000 + i as u32, i as u64 + 1)).collect();
        let total: u64 = free.iter().map(FreeTexture::texels).sum();
        assert!(total > FREE_FLOOR_TEXELS);
        assert!(!free_textures_to_destroy(&free, 0).is_empty());
        assert!(free_textures_to_destroy(&free, total).is_empty());
    }

    #[test]
    fn the_per_size_rule_keeps_the_first_two_of_a_size() {
        let free: Vec<_> = (0..5).map(|i| FreeTexture { index: i, width: 64, height: 64, channels: Channels::Rgba, released: 10 - i as u64 }).collect();
        assert_eq!(free_textures_to_destroy(&free, 0), vec![2, 3, 4]);
    }

    #[test]
    fn textures_of_fewer_channels_are_their_own_kind_and_weigh_less() {
        // Two of each kind are kept: one-channel textures do not push out
        // four-channel ones of the same size.
        let kinds = [Channels::Rgba, Channels::R, Channels::Rgba, Channels::R, Channels::Rg];
        let free: Vec<_> = kinds.iter().enumerate().map(|(i, &channels)| FreeTexture { index: i, width: 64, height: 64, channels, released: i as u64 }).collect();
        assert!(free_textures_to_destroy(&free, 0).is_empty());
        assert_eq!(texels(64, 64, Channels::R) * 4, texels(64, 64, Channels::Rgba));
        assert_eq!(texels(64, 64, Channels::Rg) * 2, texels(64, 64, Channels::Rgba));
    }
}
