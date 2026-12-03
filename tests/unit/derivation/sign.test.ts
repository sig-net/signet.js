import { type AnchorProvider } from '@coral-xyz/anchor'
import { PublicKey } from '@solana/web3.js'
import type { PublicClient, WalletClient } from 'viem'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type * as Signet from '../../../src'

// Copied from the vectors computed by the MPC's `derive_epsilon` at sig-net/mpc b8a1744e (probe v2-vectors).
const ROOT_PUBLIC_KEY =
  '044f355bdcb7cc0af728ef3cceb9615d90684bb5b2ca5f859ab0f0b704075871aa385b6b1b8ead809ca67454d9683fcf2ba03456d6fe2c4abe2b07f0fbdbb2f1c1'

const REQUEST_SENT = 'request sent'

interface SignUnderTest {
  sign: (keyVersion: number) => Promise<unknown>
  /** The public methods that build or send the same request without `sign`. */
  builders: Array<[string, (keyVersion: number) => Promise<unknown>]>
  request: ReturnType<typeof vi.fn>
}

// Each contract's first step after the key version check is stubbed, so no test reaches a network.
const CONTRACTS = [
  [
    'solana',
    (signet: typeof Signet): SignUnderTest => {
      const contract = new signet.contracts.solana.ChainSignatureContract({
        provider: {
          connection: { rpcEndpoint: 'http://localhost:8899' },
          wallet: { publicKey: PublicKey.default },
        } as unknown as AnchorProvider,
        programId: 'SigDHT99hPznk4d9SAxWLoBnKWT8jcob5pV8X7ti8SM',
        config: { rootPublicKey: ROOT_PUBLIC_KEY },
      })
      const { methods } = (
        contract as unknown as { program: { methods: { sign: () => never } } }
      ).program
      const request = vi.spyOn(methods, 'sign').mockImplementation(() => {
        throw new Error(REQUEST_SENT)
      })
      const args = (keyVersion: number) => ({
        payload: Array(32).fill(1),
        path: '',
        key_version: keyVersion,
      })
      return {
        sign: async (keyVersion) => await contract.sign(args(keyVersion)),
        builders: [
          [
            'getSignRequestInstruction',
            async (keyVersion) =>
              await contract.getSignRequestInstruction(args(keyVersion)),
          ],
        ],
        request: request as unknown as ReturnType<typeof vi.fn>,
      }
    },
  ],
  [
    'evm',
    (signet: typeof Signet): SignUnderTest => {
      const contract = new signet.contracts.evm.ChainSignatureContract({
        publicClient: {} as PublicClient,
        walletClient: {
          account: { address: '0x52908400098527886E0F7030069857D2E4169EE7' },
        } as unknown as WalletClient,
        contractAddress: '0x857ED3A242B59cC24144814a0DF41C397a3811E6',
        rootPublicKey: ROOT_PUBLIC_KEY,
      })
      const request = vi
        .spyOn(contract, 'getCurrentSignatureDeposit')
        .mockRejectedValue(new Error(REQUEST_SENT))
      const args = (keyVersion: number) => ({
        payload: Array(32).fill(1),
        path: '',
        key_version: keyVersion,
      })
      return {
        sign: async (keyVersion) => await contract.sign(args(keyVersion)),
        builders: [
          [
            'getSignRequestParams',
            async (keyVersion) =>
              await contract.getSignRequestParams(args(keyVersion)),
          ],
          [
            'createSignatureRequest',
            async (keyVersion) =>
              await contract.createSignatureRequest(args(keyVersion)),
          ],
        ],
        request: request as unknown as ReturnType<typeof vi.fn>,
      }
    },
  ],
] as const

const load = async (): Promise<typeof Signet> => {
  vi.resetModules()
  return await import('../../../src')
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('sign key version', () => {
  it.each(
    CONTRACTS.flatMap(([name, build]) => [
      [name, 0, 'key version 0 is not supported', build] as const,
      [name, 3, 'key version 3 is not supported', build] as const,
    ])
  )(
    '%s sign refuses key version %i before sending',
    async (_name, keyVersion, error, build) => {
      const contract = build(await load())
      await expect(contract.sign(keyVersion)).rejects.toThrow(error)
      expect(contract.request).not.toHaveBeenCalled()
    }
  )

  it.each(
    CONTRACTS.flatMap(([name, build]) => [
      [name, 0, 'key version 0 is not supported', build] as const,
      [name, 3, 'key version 3 is not supported', build] as const,
    ])
  )(
    '%s request builders refuse key version %i before sending',
    async (_name, keyVersion, error, build) => {
      const contract = build(await load())
      expect(contract.builders.length).toBeGreaterThan(0)
      for (const [builder, run] of contract.builders) {
        await expect(run(keyVersion), builder).rejects.toThrow(error)
      }
      expect(contract.request).not.toHaveBeenCalled()
    }
  )

  it.each(CONTRACTS)(
    '%s sign sends key version 2 without a warning',
    async (_name, build) => {
      const contract = build(await load())
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
      await expect(contract.sign(2)).rejects.toThrow(REQUEST_SENT)
      expect(contract.request).toHaveBeenCalledTimes(1)
      expect(warn).not.toHaveBeenCalled()
    }
  )

  it.each(CONTRACTS)(
    '%s sign sends key version 1 and warns once per process',
    async (_name, build) => {
      const contract = build(await load())
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
      await expect(contract.sign(1)).rejects.toThrow(REQUEST_SENT)
      await expect(contract.sign(1)).rejects.toThrow(REQUEST_SENT)
      expect(contract.request).toHaveBeenCalledTimes(2)
      expect(warn).toHaveBeenCalledTimes(1)
      expect(warn).toHaveBeenCalledWith(
        'key version 1 is deprecated for new accounts: an existing account keeps its own key version, because key version 2 derives a different address'
      )
    }
  )
})
