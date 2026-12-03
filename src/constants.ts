import { type NajPublicKey } from '@types'

export const ENVS = {
  TESTNET_DEV: 'TESTNET_DEV',
  TESTNET: 'TESTNET',
  MAINNET: 'MAINNET',
} as const

export const CHAINS = {
  ETHEREUM: 'ETHEREUM',
  SOLANA: 'SOLANA',
  CANTON: 'CANTON',
} as const

/**
 * Root public keys for the Sig Network Smart Contracts across different environments.
 *
 * These keys should never change.
 */
export const ROOT_PUBLIC_KEYS: Record<keyof typeof ENVS, NajPublicKey> = {
  [ENVS.TESTNET_DEV]:
    'secp256k1:54hU5wcCmVUPFWLDALXMh1fFToZsVXrx9BbTbHzSfQq1Kd1rJZi52iPa4QQxo6s5TgjWqgpY8HamYuUDzG6fAaUq',
  [ENVS.TESTNET]:
    'secp256k1:3Ww8iFjqTHufye5aRGUvrQqETegR4gVUcW8FX5xzscaN9ENhpkffojsxJwi6N1RbbHMTxYa9UyKeqK3fsMuwxjR5',
  [ENVS.MAINNET]:
    'secp256k1:4tY4qMzusmgX5wYdG35663Y3Qar3CTbpApotwk9ZKLoF79XA4DjG8XoByaKdNHKQX9Lz5hd7iJqsWdTKyA7dKa6Z',
}

/**
 * Chain IDs used in the key derivation function (KDF) for deriving child public keys to
 * distinguish between different chains.
 *
 * @see {@link derivePublicKeyByPurpose} in cryptography.ts for usage details
 */
export const KDF_CHAIN_IDS = {
  [CHAINS.ETHEREUM]: 'eip155:1',
  [CHAINS.SOLANA]: 'solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp',
  [CHAINS.CANTON]: 'canton:global',
} as const

/** Key version whose derivation path names no purpose, deprecated. */
export const LEGACY_MPC_KEY_VERSION_1 = 1

/** Key version whose derivation path names the key's purpose. */
export const MPC_KEY_VERSION_2 = 2

/** The highest key version this library derives. */
export const LATEST_MPC_KEY_VERSION = MPC_KEY_VERSION_2

/** The lowest key version with `bidirectional` and `attestation` keys. */
export const MIN_BIDI_KEY_VERSION = MPC_KEY_VERSION_2

/**
 * The purposes the MPC derives a key for at key version 2, each with its own derivation path.
 */
export const KEY_PURPOSES = {
  PLAIN: 'plain',
  BIDIRECTIONAL: 'bidirectional',
  ATTESTATION: 'attestation',
  SYSTEM: 'system',
} as const

/**
 * One of the values of {@link KEY_PURPOSES}.
 */
export type KeyPurpose = (typeof KEY_PURPOSES)[keyof typeof KEY_PURPOSES]

/**
 * Contract addresses for different chains and environments.
 *
 * - Testnet Dev: Used for internal development, very unstable
 * - Testnet: Used for external development, stable
 * - Mainnet: Production contract address
 *
 * @see ChainSignatureContract documentation for implementation details
 */
export const CONTRACT_ADDRESSES: Record<
  keyof typeof CHAINS,
  Record<keyof typeof ENVS, string>
> = {
  [CHAINS.ETHEREUM]: {
    [ENVS.TESTNET_DEV]: '0x69C6b28Fdc74618817fa380De29a653060e14009',
    [ENVS.TESTNET]: '0x83458E8Bf8206131Fe5c05127007FA164c0948A2',
    [ENVS.MAINNET]: '0xf8bdC0612361a1E49a8E01423d4C0cFc5dF4791A',
  },
  [CHAINS.SOLANA]: {
    [ENVS.TESTNET_DEV]: 'SigDHT99hPznk4d9SAxWLoBnKWT8jcob5pV8X7ti8SM',
    [ENVS.TESTNET]: 'SigTVbfRK9LsXWpSv9KgpabrQcFKr5hDdUwMhYsXyKg',
    [ENVS.MAINNET]: 'SigMcRMjKfnC7RDG5q4yUMZM1s5KJ9oYTPP4NmJRDRw',
  },
  [CHAINS.CANTON]: {
    [ENVS.TESTNET_DEV]: '',
    [ENVS.TESTNET]: '',
    [ENVS.MAINNET]: '',
  },
}
