fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("ios") {
        println!("cargo:rerun-if-changed=src/ios.m");
        println!("cargo:rustc-link-lib=framework=UIKit");
        cc::Build::new()
            .file("src/ios.m")
            .flag("-fobjc-arc")
            .flag("-fblocks")
            .compile("forge_ios");
    }
    tauri_build::build()
}
