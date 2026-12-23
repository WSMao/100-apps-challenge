use pixels_lib::{capture::RgbaImage, inbox::Inbox};

#[test]
fn images_wait_in_the_order_they_were_added() {
    let mut inbox = Inbox::default();
    inbox.add(RgbaImage::new(1, 1));
    inbox.add(RgbaImage::new(2, 1));

    assert_eq!(inbox.take().map(|image| image.width()), Some(1));
    assert_eq!(inbox.take().map(|image| image.width()), Some(2));
    assert!(inbox.take().is_none());
}

#[test]
fn quitting_would_lose_images_until_the_editor_says_all_are_saved() {
    let mut inbox = Inbox::default();
    assert!(!inbox.has_unsaved());

    inbox.add(RgbaImage::new(1, 1));
    assert!(inbox.has_unsaved(), "still waiting for the editor");
    inbox.take();
    assert!(inbox.has_unsaved(), "taken, and not reported on yet");

    inbox.set_unsaved(false);
    assert!(!inbox.has_unsaved());
    inbox.set_unsaved(true);
    assert!(inbox.has_unsaved());

    inbox.set_unsaved(false);
    inbox.add(RgbaImage::new(1, 1));
    assert!(inbox.has_unsaved());
}
