import { secp256k1 } from '@noble/curves/secp256k1.js'
import { base58, hex } from '@scure/base'
import { keccak256, recoverAddress, createPublicClient, http } from 'viem'

import {
  KDF_CHAIN_IDS,
  KEY_PURPOSES,
  type KeyPurpose,
  LATEST_MPC_KEY_VERSION,
  LEGACY_MPC_KEY_VERSION_1,
  MIN_BIDI_KEY_VERSION,
  MPC_KEY_VERSION_2,
} from '@constants'
import type { BaseChainSignatureContract } from '@contracts/ChainSignatureContract'
import {
  type RootPublicKey,
  type MPCSignature,
  type RSVSignature,
  type UncompressedPubKeySEC1,
} from '@types'

import { chainAdapters } from '..'

export const toRSV = (signature: MPCSignature): RSVSignature => {
  if (
    'bigR' in signature &&
    'x' in signature.bigR &&
    's' in signature &&
    typeof signature.s === 'bigint'
  ) {
    return {
      r: signature.bigR.x.toString(16).padStart(64, '0'),
      s: signature.s.toString(16).padStart(64, '0'),
      v: signature.recoveryId + 27,
    }
  }

  throw new Error('Invalid signature format')
}

/**
 * Compresses an uncompressed public key to its compressed format following SEC1 standards.
 * In SEC1, a compressed public key consists of a prefix (02 or 03) followed by the x-coordinate.
 * The prefix indicates whether the y-coordinate is even (02) or odd (03).
 *
 * @param uncompressedPubKeySEC1 - The uncompressed public key in hex format, with or without '04' prefix
 * @returns The compressed public key in hex format
 * @throws Error if the uncompressed public key length is invalid
 */
export const compressPubKey = (
  uncompressedPubKeySEC1: UncompressedPubKeySEC1
): string => {
  const slicedPubKey = uncompressedPubKeySEC1.slice(2)

  if (slicedPubKey.length !== 128) {
    throw new Error('Invalid uncompressed public key length')
  }

  const x = slicedPubKey.slice(0, 64)
  const y = slicedPubKey.slice(64)

  const isEven = parseInt(y.slice(-1), 16) % 2 === 0
  const prefix = isEven ? '02' : '03'

  return prefix + x
}

/**
 * Normalizes any supported public key format to an uncompressed SEC1 public key.
 *
 * Supported formats:
 * - NAJ format: `secp256k1:base58...`
 * - Uncompressed SEC1: `04` prefix + 128 hex chars (64 bytes)
 * - Compressed SEC1: `02` or `03` prefix + 64 hex chars (32 bytes)
 */
export const normalizeToUncompressedPubKey = (
  key: RootPublicKey
): UncompressedPubKeySEC1 => {
  if (key.startsWith('secp256k1:')) {
    const decodedKey = base58.decode(key.split(':')[1])
    return `04${hex.encode(decodedKey)}`
  }

  if (key.startsWith('04') && key.length === 130) {
    return key as UncompressedPubKeySEC1
  }

  if ((key.startsWith('02') || key.startsWith('03')) && key.length === 66) {
    const point = secp256k1.Point.fromHex(key)
    return point.toHex(false) as UncompressedPubKeySEC1
  }

  throw new Error(
    `Unsupported public key format. Expected NAJ (secp256k1:base58...), uncompressed (04 + 128 hex), or compressed (02/03 + 64 hex) key. Received: ${key.slice(0, 20)}...`
  )
}

const KEY_VERSION_1_DERIVATION_PREFIX = 'sig.network v2.0.0 epsilon derivation'
const KEY_VERSION_2_DERIVATION_PREFIX = 'sig.network derivation'
const KEY_VERSION_1_SYSTEM_SENDER = '%admin#'

const KEY_VERSION_1_WARNING =
  'key version 1 is deprecated for new accounts: an existing account keeps its own key version, because key version 2 derives a different address'

let keyVersion1WarningShown = false

const KEY_PURPOSE_VALUES: readonly string[] = Object.values(KEY_PURPOSES)

/**
 * Throws when the key version cannot derive a key of the purpose.
 */
export function assertKeyVersionForPurpose(
  keyVersion: number,
  purpose: KeyPurpose
): void {
  if (typeof keyVersion !== 'number' || !Number.isInteger(keyVersion)) {
    throw new Error(`key version ${String(keyVersion)} is not supported`)
  }

  if (!KEY_PURPOSE_VALUES.includes(purpose)) {
    throw new Error(`key purpose ${String(purpose)} is not supported`)
  }

  if (keyVersion > LATEST_MPC_KEY_VERSION) {
    throw new Error(`key version ${keyVersion} is not supported`)
  }

  if (
    (purpose === KEY_PURPOSES.BIDIRECTIONAL ||
      purpose === KEY_PURPOSES.ATTESTATION) &&
    keyVersion < MIN_BIDI_KEY_VERSION
  ) {
    throw new Error(`key version ${keyVersion}: predates bidirectional keys`)
  }

  if (keyVersion < LEGACY_MPC_KEY_VERSION_1) {
    throw new Error(`key version ${keyVersion} is not supported`)
  }
}

/**
 * Logs the key version 1 deprecation warning, once per process.
 */
export function warnIfKeyVersion1(keyVersion: number): void {
  if (keyVersion === LEGACY_MPC_KEY_VERSION_1 && !keyVersion1WarningShown) {
    keyVersion1WarningShown = true
    console.warn(KEY_VERSION_1_WARNING)
  }
}

/**
 * Builds the string whose keccak256 is the epsilon of a key, as the MPC builds it.
 */
export function buildDerivationPath(args: {
  keyVersion: number
  purpose: KeyPurpose
  chainId: string
  sender: string
  path: string
}): string {
  const { keyVersion, purpose, chainId, path } = args
  // The MPC renders an Ethereum requester as lowercase hex, so a checksummed spelling must derive the same key.
  const sender =
    chainId === KDF_CHAIN_IDS.ETHEREUM ? args.sender.toLowerCase() : args.sender
  assertKeyVersionForPurpose(keyVersion, purpose)

  if (keyVersion === MPC_KEY_VERSION_2) {
    const prefix = `${KEY_VERSION_2_DERIVATION_PREFIX}:${keyVersion}:${purpose}:${chainId}`
    switch (purpose) {
      case KEY_PURPOSES.PLAIN:
      case KEY_PURPOSES.BIDIRECTIONAL:
        return `${prefix}:${sender}:${path}`
      case KEY_PURPOSES.ATTESTATION:
        return `${prefix}:${sender}`
      case KEY_PURPOSES.SYSTEM:
        return `${prefix}:${path}`
      default:
        throw new Error(`key purpose ${String(purpose)} is not supported`)
    }
  }

  if (keyVersion === LEGACY_MPC_KEY_VERSION_1) {
    switch (purpose) {
      case KEY_PURPOSES.PLAIN:
        return `${KEY_VERSION_1_DERIVATION_PREFIX}:${chainId}:${sender}:${path}`
      case KEY_PURPOSES.SYSTEM:
        return `${KEY_VERSION_1_DERIVATION_PREFIX}:${chainId}:${KEY_VERSION_1_SYSTEM_SENDER}:${path}`
      default:
        throw new Error(
          `key version ${keyVersion}: predates bidirectional keys`
        )
    }
  }

  throw new Error(`key version ${String(keyVersion)} is not supported`)
}

/**
 * Derives the public key of a purpose from the root public key, as the MPC derives it.
 */
export function derivePublicKeyByPurpose(args: {
  rootPublicKey: UncompressedPubKeySEC1
  purpose: KeyPurpose
  chainId: string
  keyVersion: number
  sender: string
  path: string
}): UncompressedPubKeySEC1 {
  const { rootPublicKey, purpose, chainId, keyVersion, sender, path } = args
  const validChainIds: string[] = Object.values(KDF_CHAIN_IDS)
  if (!validChainIds.includes(chainId)) {
    throw new Error('Invalid chain ID')
  }

  const derivationPath = buildDerivationPath({
    keyVersion,
    purpose,
    chainId,
    sender,
    path,
  })

  warnIfKeyVersion1(keyVersion)

  const scalarHex = keccak256(new TextEncoder().encode(derivationPath)).slice(2)

  const rootPoint = secp256k1.Point.fromHex(rootPublicKey)
  const scalarTimesG = secp256k1.Point.BASE.multiply(BigInt(`0x${scalarHex}`))
  const childPoint = rootPoint.add(scalarTimesG)

  return childPoint.toHex(false) as UncompressedPubKeySEC1
}

/**
 * Derives the `plain` key of a sender and path, at key version 2, or 1 which is deprecated.
 *
 * @param rootUncompressedPubKeySEC1 - The root public key in uncompressed SEC1 format (e.g. 04 || x || y)
 * @param predecessorId - The address of the account calling the signer contract (e.g EOA or Contract Address)
 * @param path - Derivation path suffix (defaults to empty string)
 * @param chainId - CAIP-2 identifier of the chain the request comes from
 * @param keyVersion - Key version, 2 or 1
 * @returns The derived child public key in uncompressed SEC1 format (04 || x || y)
 */
export function deriveChildPublicKey(
  rootUncompressedPubKeySEC1: UncompressedPubKeySEC1,
  predecessorId: string,
  path: string = '',
  chainId: string,
  keyVersion: number
): UncompressedPubKeySEC1 {
  return derivePublicKeyByPurpose({
    rootPublicKey: rootUncompressedPubKeySEC1,
    purpose: KEY_PURPOSES.PLAIN,
    chainId,
    keyVersion,
    sender: predecessorId,
    path,
  })
}

/**
 * Derives the key a contract verifies bidirectional responses with.
 *
 * @throws When the key version has no attestation key
 */
export function deriveAttestationPublicKey(
  rootPublicKey: UncompressedPubKeySEC1,
  sender: string,
  chainId: string,
  keyVersion: number
): UncompressedPubKeySEC1 {
  return derivePublicKeyByPurpose({
    rootPublicKey,
    purpose: KEY_PURPOSES.ATTESTATION,
    chainId,
    keyVersion,
    sender,
    path: '',
  })
}

/**
 * Verifies that a secp256k1 signature was created by the expected derived address
 * by recovering the signing address and comparing it with the address derived from the contract.
 *
 * @param signature - The RSV signature to verify
 * @param payload - The original message that was signed (as byte array)
 * @param requesterAddress - The address of the requester
 * @param path - The derivation path used for key generation
 * @param contract - The contract instance for deriving addresses
 * @returns Promise resolving to true if the recovered address matches the expected address
 */
export async function verifyRecoveredAddress(
  signature: RSVSignature,
  payload: number[] | Uint8Array,
  requesterAddress: string,
  path: string,
  contract: BaseChainSignatureContract,
  keyVersion: number
): Promise<boolean> {
  try {
    // Derive the expected address using EVM chain adapter
    // We use EVM adapter even for non-EVM chains since we're dealing with secp256k1 signatures
    const evm = new chainAdapters.evm.EVM({
      publicClient: createPublicClient({
        transport: http('https://dontcare.com'),
      }),
      contract,
    })

    const { address: expectedAddress } = await evm.deriveAddressAndPublicKey(
      requesterAddress,
      path,
      keyVersion
    )

    const recoveredAddress = await recoverAddress({
      hash: new Uint8Array(payload),
      signature: {
        r: `0x${signature.r}`,
        s: `0x${signature.s}`,
        yParity: signature.v - 27,
      },
    })

    return recoveredAddress.toLowerCase() === expectedAddress.toLowerCase()
  } catch (error) {
    console.error('Signature verification failed:', error)
    return false
  }
}
