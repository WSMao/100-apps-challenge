// swift-tools-version: 5.10
import PackageDescription

let package = Package(
    name: "VritingMac",
    platforms: [
        .macOS(.v14)
    ],
    products: [
        .library(
            name: "VritingMacApp",
            targets: ["VritingMacApp"]
        ),
        .executable(
            name: "Vriting",
            targets: ["Vriting"]
        )
    ],
    dependencies: [
        .package(path: "../CoreKit")
    ],
    targets: [
        .target(
            name: "VritingMacApp",
            dependencies: [
                .product(name: "CoreKit", package: "CoreKit")
            ],
            path: "Sources/VritingMacApp"
        ),
        .executableTarget(
            name: "Vriting",
            dependencies: ["VritingMacApp"],
            path: "Sources/Vriting"
        ),
        .testTarget(
            name: "VritingMacTests",
            dependencies: [
                "VritingMacApp",
                .product(name: "CoreKit", package: "CoreKit")
            ],
            path: "Tests/VritingMacTests"
        )
    ]
)
