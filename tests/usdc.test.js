import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { TipVerificationError, isEvmAddress, isSupportedChain, isTxHash, SUPPORTED_CHAIN_IDS, } from "../src/payments/usdc.js";
describe("USDC helpers", () => {
    it("isSupportedChain recognizes configured chains", () => {
        assert.equal(isSupportedChain(84532), true); // Base Sepolia
        assert.equal(isSupportedChain(999999), false);
        assert.ok(SUPPORTED_CHAIN_IDS.length > 0);
    });
    it("isEvmAddress validates 0x-prefixed addresses", () => {
        assert.equal(isEvmAddress("0x742d35Cc6634C0532925a3b844Bc9e7595f0bEb0"), true);
        assert.equal(isEvmAddress("not-an-address"), false);
    });
    it("isTxHash validates 32-byte hashes", () => {
        assert.equal(isTxHash("0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"), true);
        assert.equal(isTxHash("0xshort"), false);
    });
    it("TipVerificationError carries a code", () => {
        const err = new TipVerificationError("nope", "TX_NOT_FOUND");
        assert.equal(err.code, "TX_NOT_FOUND");
        assert.equal(err.name, "TipVerificationError");
    });
});
//# sourceMappingURL=usdc.test.js.map