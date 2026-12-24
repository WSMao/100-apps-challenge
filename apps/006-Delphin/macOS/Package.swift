// swift-tools-version: 6.0

import PackageDescription

let package = Package(
    name: "DelphinMac",
    platforms: [
        .macOS(.v15)
    ],
    products: [
        .library(
            name: "DelphinMacKit",
            targets: ["DelphinMacKit"]
        ),
        .executable(
            name: "DelphinMac",
            targets: ["DelphinMac"]
        )
    ],
    dependencies: [
        .package(path: "../Packages/DelphinCore")
    ],
    targets: [
        .target(
            name: "DelphinMacKit",
            dependencies: [
                .product(name: "DelphinCore", package: "DelphinCore")
            ]
        ),
        .executableTarget(
            name: "DelphinMac",
            dependencies: [
                "DelphinMacKit",
                .product(name: "DelphinCore", package: "DelphinCore")
            ]
        ),
        .testTarget(
            name: "DelphinMacTests",
            dependencies: [
                "DelphinMacKit",
                .product(name: "DelphinCore", package: "DelphinCore")
            ]
        )
    ]
)
