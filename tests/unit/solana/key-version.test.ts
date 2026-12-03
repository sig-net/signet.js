import { type AnchorProvider } from '@coral-xyz/anchor'
import { PublicKey } from '@solana/web3.js'
import { describe, expect, it } from 'vitest'

import { KEY_PURPOSES } from '../../../src/constants'
import { ChainSignatureContract } from '../../../src/contracts/solana/ChainSignaturesContract'
import { getRequestIdBidirectional } from '../../../src/contracts/solana/utils'

// Vectors from the MPC's derive_epsilon at sig-net/mpc commit b8a1744e.
const ROOT_PUBLIC_KEY =
  '044f355bdcb7cc0af728ef3cceb9615d90684bb5b2ca5f859ab0f0b704075871aa385b6b1b8ead809ca67454d9683fcf2ba03456d6fe2c4abe2b07f0fbdbb2f1c1'
const SENDER = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU'
const PATH = "m/44'/60'/0'/0/0"
const PLAIN_CHILD_PUBLIC_KEY =
  '04e638726ad8b2b27ec11416e37061d51dc8ebd08498da34032a00d4cb47b822cb423f1b0e636d32b313c79c3b0fd9b88a2406a724b5e0d477c5aa18c598940cf4'
const BIDIRECTIONAL_CHILD_PUBLIC_KEY =
  '04d56ca3212bf16383e6e03dbb060f399f00134c86e926a063006a970c7bbb07b4677e25c0d80fe9f09a75026b3123ceb109fa12ed9fb55900f5e4fd41494132fd'

const programId = 'SigDHT99hPznk4d9SAxWLoBnKWT8jcob5pV8X7ti8SM'
const contract = () =>
  new ChainSignatureContract({
    provider: {
      connection: { rpcEndpoint: 'http://localhost:8899' },
      wallet: { publicKey: PublicKey.default },
    } as unknown as AnchorProvider,
    programId,
    config: { rootPublicKey: ROOT_PUBLIC_KEY },
  })

const requestIdArgs = (keyVersion: number) => ({
  sender: SENDER,
  payload: new Uint8Array(32),
  caip2Id: 'eip155:1',
  keyVersion,
  path: PATH,
  algo: 'ECDSA',
  dest: '',
  params: '',
})

const instructionArgs = (keyVersion: number) => ({
  serializedTransaction: Buffer.alloc(32),
  caip2Id: 'eip155:1',
  keyVersion,
  path: PATH,
  algo: 'ECDSA',
  dest: '',
  params: '',
  outputDeserializationSchema: Buffer.alloc(0),
  respondSerializationSchema: Buffer.alloc(0),
})

const refusals = [
  [
    0,
    'key version 0 is not supported: this library derives key version 2 only',
  ],
  [
    1,
    'key version 1 is not supported: this library derives key version 2 only',
  ],
  [3, 'key version 3 is not supported'],
] as const

describe('bidirectional key version', () => {
  it.each(refusals)(
    'getRequestIdBidirectional refuses key version %i',
    (keyVersion, message) => {
      expect(() =>
        getRequestIdBidirectional(requestIdArgs(keyVersion))
      ).toThrow(message)
    }
  )

  it('getRequestIdBidirectional returns a request id at key version 2', () => {
    expect(getRequestIdBidirectional(requestIdArgs(2))).toMatch(
      /^0x[0-9a-f]{64}$/
    )
  })

  it.each(refusals)(
    'getSignBidirectionalInstruction refuses key version %i',
    async (keyVersion, message) => {
      await expect(
        contract().getSignBidirectionalInstruction(
          instructionArgs(keyVersion),
          {
            requester: PublicKey.default,
            feePayer: PublicKey.default,
          }
        )
      ).rejects.toThrow(message)
    }
  )
})

describe('getDerivedPublicKey by purpose', () => {
  it('derives the bidirectional key', async () => {
    await expect(
      contract().getDerivedPublicKey({
        predecessor: SENDER,
        path: PATH,
        keyVersion: 2,
        purpose: KEY_PURPOSES.BIDIRECTIONAL,
      })
    ).resolves.toBe(BIDIRECTIONAL_CHILD_PUBLIC_KEY)
  })

  it('derives the plain key', async () => {
    await expect(
      contract().getDerivedPublicKey({
        predecessor: SENDER,
        path: PATH,
        keyVersion: 2,
        purpose: KEY_PURPOSES.PLAIN,
      })
    ).resolves.toBe(PLAIN_CHILD_PUBLIC_KEY)
  })

  it('refuses to derive when the purpose is left out', async () => {
    await expect(
      contract().getDerivedPublicKey({
        predecessor: SENDER,
        path: PATH,
        keyVersion: 2,
      } as unknown as Parameters<
        ReturnType<typeof contract>['getDerivedPublicKey']
      >[0])
    ).rejects.toThrow('key purpose undefined is not supported')
  })
})
