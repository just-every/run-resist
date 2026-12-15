import Foundation
import FoundationModels

// Offline development transport. The Node adapter constructs this envelope
// from the same validated packet, instructions and enum schema as Workers AI.
struct Input: Decodable {
    let instructions: String
    let packet: String
    let ids: [String]
    let actions: [String]
    let reasons: [String]
}

func run() async throws {
    let bytes = FileHandle.standardInput.readData(ofLength: 4097)
    guard bytes.count <= 4096 else { throw Failure.invalidInput }
    let input = try JSONDecoder().decode(Input.self, from: bytes)
    let schema = DynamicGenerationSchema(name: "ServiceAssessment", properties: [
        .init(name: "reason", schema: .init(name: "Reason", anyOf: input.reasons)),
        .init(name: "action", schema: .init(name: "Action", anyOf: input.actions)),
        .init(name: "id", schema: .init(name: "PacketID", anyOf: input.ids))
    ])
    let model = SystemLanguageModel.default
    guard model.isAvailable else { throw Failure.unavailable }
    let session = LanguageModelSession(model: model, tools: [], instructions: input.instructions)
    let response = try await session.respond(
        to: input.packet,
        schema: GenerationSchema(root: schema, dependencies: []),
        options: GenerationOptions(temperature: 0, maximumResponseTokens: 128)
    )
    print(response.content.jsonString)
}

enum Failure: Error { case invalidInput, unavailable }

do {
    try await run()
} catch Failure.unavailable {
    FileHandle.standardError.write(Data("Apple Intelligence is unavailable on this Mac.\n".utf8))
    exit(1)
} catch {
    FileHandle.standardError.write(Data("local-model-failed\n".utf8))
    exit(1)
}
