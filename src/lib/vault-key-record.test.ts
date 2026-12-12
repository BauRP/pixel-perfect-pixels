import { describe, expect, it } from "vitest";
import { isDeviceBoundVaultRecord, isLegacyVaultSecrets } from "./vault-key-record";
import { parseVaultMetadata } from "./vault-transaction";

describe("versioned Safe key metadata", () => {
  const legacy={salt:"salt",iterations:210000,wrappedKey:"key",wrapIv:"iv",verifier:"check",verifierIv:"iv"};
  const bound={format:"android-keystore-v1",iv:"AAAAAAAAAAAAAAAA",ciphertext:"AAAAAAAAAAAAAAAAAAAAAAAA"};
  it("admits the existing legacy and exact device-bound records without restoring unlocked", () => {
    expect(isLegacyVaultSecrets(legacy)).toBe(true);
    expect(isDeviceBoundVaultRecord(bound)).toBe(true);
    const result=parseVaultMetadata(JSON.stringify({folders:[],crypto:bound,unlocked:true}),{folders:[],crypto:null,unlocked:false});
    expect(result.crypto).toEqual(bound);
    expect(result.unlocked).toBe(false);
  });
  it("refuses malformed or mixed formats without falling back to a PIN-only record", () => {
    for(const value of [{...bound,...legacy},{...legacy,format:"unknown"},{...bound,iv:"bad"},
      {...bound,ciphertext:"A".repeat(8196)},{...bound,ciphertext:"AAAA===="},{...bound,extra:true}]) {
      expect(isDeviceBoundVaultRecord(value)).toBe(false);
      expect(isLegacyVaultSecrets(value)).toBe(false);
      expect(()=>parseVaultMetadata(JSON.stringify({folders:[],crypto:value}),{folders:[],unlocked:false})).toThrow();
    }
  });
});
