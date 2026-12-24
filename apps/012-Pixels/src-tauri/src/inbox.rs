//! Images on their way to the editor, and whether quitting now would lose any.
//! The documents themselves live in the editor's web side.

use std::collections::VecDeque;

use crate::capture::RgbaImage;

#[derive(Default)]
pub struct Inbox {
    waiting: VecDeque<RgbaImage>,
    /// Whether the editor holds a document that is not in a file.
    unsaved: bool,
    /// The user has agreed to lose whatever is unsaved.
    quitting: bool,
}

impl Inbox {
    pub fn add(&mut self, image: RgbaImage) {
        self.waiting.push_back(image);
    }

    /// The oldest waiting image, which the editor now holds, unsaved.
    pub fn take(&mut self) -> Option<RgbaImage> {
        let image = self.waiting.pop_front();
        self.unsaved |= image.is_some();
        image
    }

    pub fn set_unsaved(&mut self, unsaved: bool) {
        self.unsaved = unsaved;
    }

    pub fn has_unsaved(&self) -> bool {
        self.unsaved || !self.waiting.is_empty()
    }

    pub fn confirm_quit(&mut self) {
        self.quitting = true;
    }

    /// Whether a quit, however it was asked for, must first ask the user.
    pub fn blocks_quit(&self) -> bool {
        !self.quitting && self.has_unsaved()
    }
}
