use std::{fs, path::PathBuf};

use pixels_lib::{
    capture::{to_wire, RgbaImage},
    output::{
        absolute_folder, encode, file_names, from_wire, split_request, write_new, write_replacing,
        Format,
    },
};
use xcap::image::{load_from_memory, ImageFormat, Rgba};

fn picture() -> RgbaImage {
    RgbaImage::from_fn(3, 2, |x, y| Rgba([x as u8 * 80, y as u8 * 120, 40, 255]))
}

/// A folder of this test's own that does not exist yet.
fn folder(test: &str) -> PathBuf {
    let path = std::env::temp_dir().join(format!("pixels-{test}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&path);
    path
}

#[test]
fn reads_back_an_image_sent_over_ipc() {
    assert_eq!(from_wire(&to_wire(&picture())).unwrap(), picture());
}

#[test]
fn refuses_bytes_that_do_not_match_their_size() {
    let mut bytes = to_wire(&picture());
    bytes.pop();
    assert!(from_wire(&bytes).is_err());
    assert!(from_wire(&bytes[..3]).is_err());
}

#[test]
fn png_keeps_every_pixel() {
    let bytes = encode(&picture(), Format::Png).unwrap();

    assert_eq!(image::guess_format(&bytes).unwrap(), ImageFormat::Png);
    assert_eq!(load_from_memory(&bytes).unwrap().to_rgba8(), picture());
}

#[test]
fn jpg_is_a_jpeg_of_the_same_size_with_transparency_on_white() {
    let clear = RgbaImage::new(8, 8);

    let bytes = encode(&clear, Format::Jpg).unwrap();

    assert_eq!(image::guess_format(&bytes).unwrap(), ImageFormat::Jpeg);
    let decoded = load_from_memory(&bytes).unwrap().to_rgb8();
    assert_eq!(decoded.dimensions(), (8, 8));
    assert!(decoded.pixels().all(|p| p.0.iter().all(|&c| c > 250)));
}

#[test]
fn writes_into_a_folder_it_creates_and_never_overwrites() {
    let folder = folder("write");

    let path = write_new(&folder, "shot.png", b"first").unwrap();

    assert_eq!(path, folder.join("shot.png"));
    assert!(write_new(&folder, "shot.png", b"second").is_err());
    assert_eq!(fs::read(path).unwrap(), b"first");
    fs::remove_dir_all(folder).unwrap();
}

#[test]
fn refuses_a_name_that_leaves_the_folder() {
    let folder = folder("escape");

    assert!(write_new(&folder, "../shot.png", b"x").is_err());
    assert!(write_new(&folder, "/tmp/shot.png", b"x").is_err());
}

#[test]
fn lists_the_names_in_a_folder_that_may_not_exist() {
    let folder = folder("list");
    assert_eq!(file_names(&folder).unwrap(), Vec::<String>::new());

    write_new(&folder, "a.png", b"x").unwrap();
    assert_eq!(file_names(&folder).unwrap(), ["a.png"]);
    fs::remove_dir_all(folder).unwrap();
}

#[test]
fn splits_a_request_into_its_json_and_image() {
    let mut body = 4u32.to_le_bytes().to_vec();
    body.extend_from_slice(b"null");
    body.extend_from_slice(&to_wire(&picture()));

    let (json, image) = split_request(&body).unwrap();

    assert_eq!(json, b"null");
    assert_eq!(from_wire(image).unwrap(), picture());
    assert!(split_request(&body[..6]).is_err());
}

#[test]
fn reads_the_format_from_the_extension() {
    let of = |name: &str| Format::of(std::path::Path::new(name));

    assert_eq!(of("a.PNG"), Some(Format::Png));
    assert_eq!(of("a.jpeg"), Some(Format::Jpg));
    assert_eq!(of("a.jpg"), Some(Format::Jpg));
    assert_eq!(of("a.gif"), None);
    assert_eq!(of("a"), None);
}

#[test]
fn replacing_never_touches_a_file_outside_the_folder() {
    let root = folder("replace");
    let inner = root.join("share");
    fs::create_dir_all(&inner).unwrap();
    let victim = root.join("victim.png");
    fs::write(&victim, b"keep").unwrap();
    let absolute = victim.display().to_string();

    for name in [
        "../victim.png",
        &absolute,
        "a/../../victim.png",
        "..\\victim.png",
        "..",
        "",
    ] {
        assert!(write_replacing(&inner, name, b"x").is_err(), "{name}");
    }

    assert_eq!(fs::read(&victim).unwrap(), b"keep");
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn only_image_files_are_written_listed_or_replaced() {
    let folder = folder("kinds");

    for name in ["run.sh", ".zshrc", "shot", "shot.png.exe"] {
        assert!(write_new(&folder, name, b"x").is_err(), "{name}");
    }

    fs::create_dir_all(&folder).unwrap();
    fs::write(folder.join("secret.txt"), b"x").unwrap();
    write_replacing(&folder, "a.jpg", b"first").unwrap();
    write_replacing(&folder, "a.jpg", b"second").unwrap();
    assert_eq!(fs::read(folder.join("a.jpg")).unwrap(), b"second");
    assert_eq!(file_names(&folder).unwrap(), ["a.jpg"]);
    fs::remove_dir_all(folder).unwrap();
}

#[test]
fn a_relative_save_folder_is_refused() {
    assert!(absolute_folder("../elsewhere".into()).is_err());
    assert!(absolute_folder(std::env::temp_dir().display().to_string()).is_ok());
}

#[test]
fn overwrites_only_a_file_it_wrote_itself() {
    let dir = folder("overwrite");
    fs::create_dir_all(&dir).unwrap();
    let mine = dir.join("mine.png");
    let other = dir.join("other.png");
    fs::write(&mine, b"old").unwrap();
    fs::write(&other, b"theirs").unwrap();
    let written = pixels_lib::output::Written::default();
    written.remember(&mine);

    written.overwrite(&mine, b"new").unwrap();
    assert_eq!(fs::read(&mine).unwrap(), b"new");
    assert!(written.overwrite(&other, b"new").is_err());
    assert_eq!(fs::read(&other).unwrap(), b"theirs");
}
