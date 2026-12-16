// swift-tools-version: 6.0

import PackageDescription

let package = Package(
    name: "DelphinIOSKit",
    platforms: [
        .iOS(.v18),
        .macOS(.v15)
    ],
    products: [
        .library(
            name: "DelphinIOSKit",
            targets: ["DelphinIOSKit"]
        ),
        .executable(
            name: "DelphinIOS",
            targets: ["DelphinIOS"]
        )
    ],
    dependencies: [
        .package(path: "../Packages/DelphinCore")
    ],
    targets: [
        .target(
            name: "DelphinIOSKit",
            dependencies: [
                .product(name: "DelphinCore", package: "DelphinCore")
            ]
        ),
        .executableTarget(
            name: "DelphinIOS",
            dependencies: [
                "DelphinIOSKit",
                .product(name: "DelphinCore", package: "DelphinCore")
            ]
        ),
        .testTarget(
            name: "DelphinIOSTests",
            dependencies: [
                "DelphinIOSKit",
                .product(name: "DelphinCore", package: "DelphinCore")
            ]
        )
    ]
)
