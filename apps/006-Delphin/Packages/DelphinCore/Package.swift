// swift-tools-version: 6.0

import PackageDescription

let package = Package(
    name: "DelphinCore",
    platforms: [
        .macOS(.v15),
        .iOS(.v18)
    ],
    products: [
        .library(
            name: "DelphinCore",
            targets: ["DelphinCore"]
        )
    ],
    targets: [
        .target(
            name: "DelphinCore",
            resources: [
                .copy("Resources/delphin_offline_dict.sqlite")
            ]
        ),
        .testTarget(
            name: "DelphinCoreTests",
            dependencies: ["DelphinCore"]
        )
    ]
)
