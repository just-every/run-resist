// swift-tools-version: 6.2
import PackageDescription

let package = Package(
    name: "ResistAssessment",
    platforms: [.macOS(.v26)],
    targets: [
        .executableTarget(
            name: "resist-assess",
            path: "scripts/seeds/local-model",
            exclude: ["assess.mjs", "binding.mjs"],
            sources: ["assess.swift"]
        )
    ]
)
