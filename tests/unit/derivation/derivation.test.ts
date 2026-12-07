import { keccak256 } from 'viem'
import { describe, expect, it } from 'vitest'

import { constants, utils, type UncompressedPubKeySEC1 } from '../../../src'

const { cryptography } = utils
const { KEY_PURPOSES } = constants

const EARLIER_KEY_VERSION_HINT =
  'this library derives key version 2 only, and @sig-net/signet.js 0.6.x is the last release that derives and signs at key version 1'

// Copied from the vectors computed by the MPC's `derive_epsilon` at sig-net/mpc b8a1744e (probe v2-vectors).
const ROOT_PUBLIC_KEY: UncompressedPubKeySEC1 =
  '044f355bdcb7cc0af728ef3cceb9615d90684bb5b2ca5f859ab0f0b704075871aa385b6b1b8ead809ca67454d9683fcf2ba03456d6fe2c4abe2b07f0fbdbb2f1c1'

const KEY_VERSION_3_ERROR = 'key version 3 is not supported'

interface Vector {
  chain: 'solana' | 'ethereum'
  keyVersion: number
  purpose: constants.KeyPurpose | 'plain-empty-path'
  caip2: string
  sender: string
  path: string
  epsilon: string
  childPublicKey: UncompressedPubKeySEC1
}

const VECTORS: Vector[] = [
  {
    chain: 'solana',
    keyVersion: 2,
    purpose: 'plain',
    caip2: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
    sender: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU',
    path: "m/44'/60'/0'/0/0",
    epsilon: '2d38d414c4823bf6af5bca38aa6979b5663bcae0a0ff283ef34635c0371248a9',
    childPublicKey:
      '04e638726ad8b2b27ec11416e37061d51dc8ebd08498da34032a00d4cb47b822cb423f1b0e636d32b313c79c3b0fd9b88a2406a724b5e0d477c5aa18c598940cf4',
  },
  {
    chain: 'solana',
    keyVersion: 2,
    purpose: 'bidirectional',
    caip2: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
    sender: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU',
    path: "m/44'/60'/0'/0/0",
    epsilon: '474165cf4d4d31d9c500c44093989b7a31c9b275fab6b4ce08198037a598feb4',
    childPublicKey:
      '04d56ca3212bf16383e6e03dbb060f399f00134c86e926a063006a970c7bbb07b4677e25c0d80fe9f09a75026b3123ceb109fa12ed9fb55900f5e4fd41494132fd',
  },
  {
    chain: 'solana',
    keyVersion: 2,
    purpose: 'attestation',
    caip2: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
    sender: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU',
    path: "m/44'/60'/0'/0/0",
    epsilon: '825a86d29fd9a89e84eae077feb9513058e9a0db37e716e3100ee61cf51f268f',
    childPublicKey:
      '04de45860d84ce48a40f69b3019422ef2cf1c9188a77e5808b5543d636bc0d0201f9f557b87c8c3ba1e77c4500fcbaee23b316ac80421d92e0bf3b55cf4737a157',
  },
  {
    chain: 'solana',
    keyVersion: 2,
    purpose: 'system',
    caip2: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
    sender: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU',
    path: "m/44'/60'/0'/0/0",
    epsilon: 'b62e4fc7461b4aeccd030c6306b53d80d087aa82e42d69633390464c3b81ef43',
    childPublicKey:
      '048a8d5b6ac4baafead327fbd76aee5298046e8dad69dd7c772218257fae1a46f0351291281534316571518d3f06a1ca610b659316486b424ab1ddf9408179c600',
  },
  {
    chain: 'solana',
    keyVersion: 2,
    purpose: 'plain-empty-path',
    caip2: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
    sender: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU',
    path: '',
    epsilon: '71b5a94f3508257a765f710df9c1105d19f2da7c4ff88cab0ec08f9b80dbc831',
    childPublicKey:
      '049e5c785cda86ee164fd67e0d6a3c58de09c1b7edbd593545e44749f7fa269dc62cba351ce387677ad3c83f7f81019f39467613704c222679c22f3188f0d660f2',
  },
  {
    chain: 'ethereum',
    keyVersion: 2,
    purpose: 'plain',
    caip2: 'eip155:1',
    sender: '0x1111111111111111111111111111111111111111',
    path: 'eth-path',
    epsilon: 'a890189e97e13f4fba75dd3fff9f46396a6a38dee099ee795b01bde43d11bd7c',
    childPublicKey:
      '049aaa246eda40fbfe95c82788f992ebd266921186d0129a16872045e87ca52687cbf825938403626df368018494720687261e43409332cf6f8d9e0ffce70bf505',
  },
  {
    chain: 'ethereum',
    keyVersion: 2,
    purpose: 'bidirectional',
    caip2: 'eip155:1',
    sender: '0x1111111111111111111111111111111111111111',
    path: 'eth-path',
    epsilon: '9dbeb8f0c3ce8b1b138b6f42923ed17a68f0623bb7933d2cf2fc32a49e57347e',
    childPublicKey:
      '04b85ad1e4f5fe189aab1117865eb6125038fc522f47fe9c8912052d7171c74740727bef73ec58a5b32eb72439151ea2c885d82e62a08c9507a8f03e78700f052f',
  },
  {
    chain: 'ethereum',
    keyVersion: 2,
    purpose: 'attestation',
    caip2: 'eip155:1',
    sender: '0x1111111111111111111111111111111111111111',
    path: 'eth-path',
    epsilon: '5844026eee32f6b3ac2764ef079e16ca499aa6f7c7b3f541d13213533851b2d3',
    childPublicKey:
      '04f899bfac77c848d3c3e5ac47a6131ea478242157a188f2475e8a44f1e6be15a14e48353bc55f3f0f963563b351332d1962ff547dca5a5ab8e9843feb0e052d8f',
  },
  {
    chain: 'ethereum',
    keyVersion: 2,
    purpose: 'system',
    caip2: 'eip155:1',
    sender: '0x1111111111111111111111111111111111111111',
    path: 'eth-path',
    epsilon: '13334401f45bd71a4b939ad2228e5e11b0b9363f108940832d81edc4ed7288ea',
    childPublicKey:
      '04ac8a4504eaa491db5c67e234cc1ce0ac4cd8b6c00035e54faa98f154586fe40de8ccf1dbd5d427788a88da398a8d66b263698f10f295fe6c75262d25c438d569',
  },
  {
    chain: 'ethereum',
    keyVersion: 2,
    purpose: 'plain-empty-path',
    caip2: 'eip155:1',
    sender: '0x1111111111111111111111111111111111111111',
    path: '',
    epsilon: 'bfa1145d8fa2e803eedfb0f632c342b37e20c376a049ebc086ca985f68f3324c',
    childPublicKey:
      '04c78aad858005bd6e343a1944910e14a500e32d5e9deb3bed12d95b550e263447f1489bb4d87cd0ce44b06a5e9a1f7ca7f0ddfdaf980ce0e5c3b27355b9362e28',
  },
]

const purposeOf = (vector: Vector): constants.KeyPurpose =>
  vector.purpose === 'plain-empty-path' ? KEY_PURPOSES.PLAIN : vector.purpose

const label = '$chain key version $keyVersion $purpose'

describe('derivation', () => {
  it.each(VECTORS)(`${label}: derivePublicKeyByPurpose`, (vector) => {
    expect(
      cryptography.derivePublicKeyByPurpose({
        rootPublicKey: ROOT_PUBLIC_KEY,
        purpose: purposeOf(vector),
        chainId: vector.caip2,
        keyVersion: vector.keyVersion,
        sender: vector.sender,
        path: vector.path,
      })
    ).toBe(vector.childPublicKey)
  })

  it.each(VECTORS)(
    `${label}: buildDerivationPath hashes to epsilon`,
    (vector) => {
      const derivationPath = cryptography.buildDerivationPath({
        keyVersion: vector.keyVersion,
        purpose: purposeOf(vector),
        chainId: vector.caip2,
        sender: vector.sender,
        path: vector.path,
      })
      expect(keccak256(new TextEncoder().encode(derivationPath)).slice(2)).toBe(
        vector.epsilon
      )
    }
  )

  it.each(VECTORS.filter((vector) => purposeOf(vector) === KEY_PURPOSES.PLAIN))(
    `${label}: deriveChildPublicKey`,
    (vector) => {
      expect(
        cryptography.deriveChildPublicKey(
          ROOT_PUBLIC_KEY,
          vector.sender,
          vector.path,
          vector.caip2,
          vector.keyVersion
        )
      ).toBe(vector.childPublicKey)
    }
  )

  it.each(
    VECTORS.filter((vector) => vector.purpose === KEY_PURPOSES.ATTESTATION)
  )(`${label}: deriveAttestationPublicKey`, (vector) => {
    expect(
      cryptography.deriveAttestationPublicKey(
        ROOT_PUBLIC_KEY,
        vector.sender,
        vector.caip2,
        vector.keyVersion
      )
    ).toBe(vector.childPublicKey)
  })

  it('builds the key version 2 plain path', () => {
    expect(
      cryptography.buildDerivationPath({
        keyVersion: 2,
        purpose: KEY_PURPOSES.PLAIN,
        chainId: 'eip155:1',
        sender: '0x1111111111111111111111111111111111111111',
        path: 'eth-path',
      })
    ).toBe(
      'sig.network derivation:2:plain:eip155:1:0x1111111111111111111111111111111111111111:eth-path'
    )
  })

  const KEY_VERSION_REFUSALS = [
    [
      0,
      KEY_PURPOSES.BIDIRECTIONAL,
      `key version 0 is not supported: ${EARLIER_KEY_VERSION_HINT}`,
    ],
    [
      1,
      KEY_PURPOSES.BIDIRECTIONAL,
      `key version 1 is not supported: ${EARLIER_KEY_VERSION_HINT}`,
    ],
    [
      0,
      KEY_PURPOSES.ATTESTATION,
      `key version 0 is not supported: ${EARLIER_KEY_VERSION_HINT}`,
    ],
    [
      1,
      KEY_PURPOSES.ATTESTATION,
      `key version 1 is not supported: ${EARLIER_KEY_VERSION_HINT}`,
    ],
    [3, KEY_PURPOSES.PLAIN, KEY_VERSION_3_ERROR],
    [3, KEY_PURPOSES.BIDIRECTIONAL, KEY_VERSION_3_ERROR],
    [3, KEY_PURPOSES.ATTESTATION, KEY_VERSION_3_ERROR],
    [3, KEY_PURPOSES.SYSTEM, KEY_VERSION_3_ERROR],
    [
      0,
      KEY_PURPOSES.PLAIN,
      `key version 0 is not supported: ${EARLIER_KEY_VERSION_HINT}`,
    ],
    [
      1,
      KEY_PURPOSES.PLAIN,
      `key version 1 is not supported: ${EARLIER_KEY_VERSION_HINT}`,
    ],
    [
      0,
      KEY_PURPOSES.SYSTEM,
      `key version 0 is not supported: ${EARLIER_KEY_VERSION_HINT}`,
    ],
    [
      1,
      KEY_PURPOSES.SYSTEM,
      `key version 1 is not supported: ${EARLIER_KEY_VERSION_HINT}`,
    ],
  ] as const

  // EIP-55 spelling of an address with letters, which the MPC renders in lowercase.
  const CHECKSUMMED_SENDER = '0x52908400098527886E0F7030069857D2E4169EE7'
  const LOWERCASE_SENDER = '0x52908400098527886e0f7030069857d2e4169ee7'

  it.each([
    [
      2,
      KEY_PURPOSES.PLAIN,
      `sig.network derivation:2:plain:eip155:1:${LOWERCASE_SENDER}:eth-path`,
    ],
    [
      2,
      KEY_PURPOSES.BIDIRECTIONAL,
      `sig.network derivation:2:bidirectional:eip155:1:${LOWERCASE_SENDER}:eth-path`,
    ],
    [
      2,
      KEY_PURPOSES.ATTESTATION,
      `sig.network derivation:2:attestation:eip155:1:${LOWERCASE_SENDER}`,
    ],
  ] as const)(
    'buildDerivationPath lowercases an Ethereum sender at key version %i for %s',
    (keyVersion, purpose, expected) => {
      for (const sender of [CHECKSUMMED_SENDER, LOWERCASE_SENDER]) {
        expect(
          cryptography.buildDerivationPath({
            keyVersion,
            purpose,
            chainId: 'eip155:1',
            sender,
            path: 'eth-path',
          })
        ).toBe(expected)
      }
    }
  )

  it('derives one key for both spellings of an Ethereum sender', () => {
    const derive = (sender: string): string =>
      cryptography.derivePublicKeyByPurpose({
        rootPublicKey: ROOT_PUBLIC_KEY,
        keyVersion: 2,
        purpose: KEY_PURPOSES.BIDIRECTIONAL,
        chainId: 'eip155:1',
        sender,
        path: 'eth-path',
      })
    expect(derive(CHECKSUMMED_SENDER)).toBe(derive(LOWERCASE_SENDER))
    expect(
      cryptography.deriveAttestationPublicKey(
        ROOT_PUBLIC_KEY,
        CHECKSUMMED_SENDER,
        'eip155:1',
        2
      )
    ).toBe(
      cryptography.deriveAttestationPublicKey(
        ROOT_PUBLIC_KEY,
        LOWERCASE_SENDER,
        'eip155:1',
        2
      )
    )
  })

  it.each([
    [0, `key version 0 is not supported: ${EARLIER_KEY_VERSION_HINT}`],
    [1, `key version 1 is not supported: ${EARLIER_KEY_VERSION_HINT}`],
    [3, 'key version 3 is not supported'],
  ] as const)(
    'deriveAttestationPublicKey refuses key version %i',
    (keyVersion, error) => {
      expect(() =>
        cryptography.deriveAttestationPublicKey(
          ROOT_PUBLIC_KEY,
          LOWERCASE_SENDER,
          'eip155:1',
          keyVersion
        )
      ).toThrow(error)
    }
  )

  it('names the key versions as the MPC does', () => {
    expect(constants.MPC_KEY_VERSION_2).toBe(2)
    expect(constants.MIN_MPC_KEY_VERSION).toBe(2)
    expect(constants.LATEST_MPC_KEY_VERSION).toBe(2)
  })

  it('keeps the case of a Solana sender', () => {
    expect(
      cryptography.buildDerivationPath({
        keyVersion: 2,
        purpose: KEY_PURPOSES.PLAIN,
        chainId: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
        sender: '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU',
        path: '',
      })
    ).toBe(
      'sig.network derivation:2:plain:solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp:7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU:'
    )
  })

  it.each(KEY_VERSION_REFUSALS)(
    'buildDerivationPath refuses key version %i for %s',
    (keyVersion, purpose, error) => {
      expect(() =>
        cryptography.buildDerivationPath({
          keyVersion,
          purpose,
          chainId: 'eip155:1',
          sender: '0x1111111111111111111111111111111111111111',
          path: 'eth-path',
        })
      ).toThrow(error)
    }
  )

  it.each(KEY_VERSION_REFUSALS)(
    'derivePublicKeyByPurpose refuses key version %i for %s',
    (keyVersion, purpose, error) => {
      expect(() =>
        cryptography.derivePublicKeyByPurpose({
          rootPublicKey: ROOT_PUBLIC_KEY,
          keyVersion,
          purpose,
          chainId: 'eip155:1',
          sender: '0x1111111111111111111111111111111111111111',
          path: 'eth-path',
        })
      ).toThrow(error)
    }
  )

  const NOT_A_KEY_VERSION = [
    [
      Number.NaN,
      KEY_PURPOSES.BIDIRECTIONAL,
      'key version NaN is not supported',
    ],
    ['2', KEY_PURPOSES.BIDIRECTIONAL, 'key version 2 is not supported'],
    [2n, KEY_PURPOSES.PLAIN, 'key version 2 is not supported'],
    [1.5, KEY_PURPOSES.PLAIN, 'key version 1.5 is not supported'],
    [2, 'unknown', 'key purpose unknown is not supported'],
    [2, undefined, 'key purpose undefined is not supported'],
    [1, 'unknown', 'key purpose unknown is not supported'],
  ] as const

  it.each(NOT_A_KEY_VERSION)(
    'buildDerivationPath refuses key version %s for %s',
    (keyVersion, purpose, error) => {
      expect(() =>
        cryptography.buildDerivationPath({
          keyVersion: keyVersion as never,
          purpose: purpose as never,
          chainId: 'eip155:1',
          sender: 's',
          path: 'p',
        })
      ).toThrow(error)
    }
  )

  it.each(NOT_A_KEY_VERSION)(
    'derivePublicKeyByPurpose refuses key version %s for %s',
    (keyVersion, purpose, error) => {
      expect(() =>
        cryptography.derivePublicKeyByPurpose({
          rootPublicKey: ROOT_PUBLIC_KEY,
          keyVersion: keyVersion as never,
          purpose: purpose as never,
          chainId: 'eip155:1',
          sender: 's',
          path: 'p',
        })
      ).toThrow(error)
    }
  )

  it('refuses a chain outside KDF_CHAIN_IDS', () => {
    expect(() =>
      cryptography.derivePublicKeyByPurpose({
        rootPublicKey: ROOT_PUBLIC_KEY,
        purpose: KEY_PURPOSES.PLAIN,
        chainId: 'midnight:mainnet',
        keyVersion: 2,
        sender: '0x1111111111111111111111111111111111111111',
        path: 'eth-path',
      })
    ).toThrow('Invalid chain ID')
  })
})
