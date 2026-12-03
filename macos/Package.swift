// swift-tools-version: 6.0
import PackageDescription

let package = Package(
  name: "Nocta",
  platforms: [.macOS(.v14)],
  targets: [
    .executableTarget(
      name: "Nocta",
      path: "Sources/Nocta"
    )
  ],
  swiftLanguageModes: [.v5]
)
