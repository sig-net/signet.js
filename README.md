# Signet.js

A TypeScript library for handling multi-chain transactions and signatures using MPC (Multi-Party Computation).

## Overview

This library provides a unified interface for interacting with different blockchain networks through a common set of methods. It uses MPC for secure key management and transaction signing.

## Features

- **Multi-Chain Support**: Built-in support for EVM chains, Bitcoin, and Cosmos networks
- **Unified Interface**: Common API across all supported chains
- **MPC Integration**: Secure key management and transaction signing
- **Type Safety**: Full TypeScript support with comprehensive type definitions
- **Modular Design**: Easy to extend with new chain implementations
- **Secure**: No private keys stored or transmitted

## Installation

```bash
npm install @sig-net/signet.js
# or
yarn add @sig-net/signet.js
```

## Quick Example (EVM)

```ts twoslash
import { chainAdapters, constants, contracts } from '@sig-net/signet.js'
import { createPublicClient, http } from 'viem'
import { mainnet } from 'viem/chains'

const publicClient = createPublicClient({
  chain: mainnet,
  transport: http(),
})

// Assume you already instantiated your ChainSignatures EVM contract wrapper
const contract = new contracts.evm.ChainSignatureContract({
  publicClient,
  contractAddress: '0xYourContractAddress' as `0x${string}`,
  walletClient: /* your WalletClient */ undefined as any,
})

const evmChain = new chainAdapters.evm.EVM({
  publicClient,
  contract,
})

// Derive address and public key for a predecessor identifier
const predecessorId = '0xYourEOAOrContract'
const { address, publicKey } = await evmChain.deriveAddressAndPublicKey(
  predecessorId,
  'any_string',
  constants.LATEST_MPC_KEY_VERSION,
  constants.KEY_PURPOSES.PLAIN
)

// Check balance
const { balance, decimals } = await evmChain.getBalance(address)

// Create and sign transaction
const { transaction, hashesToSign } =
  await evmChain.prepareTransactionForSigning({
    from: address,
    to: '0x...',
    value: 1n,
  })

// Request MPC signature
const rsvSignature = await contract.sign({
  payload: hashesToSign[0],
  path: 'any_string',
  key_version: 2,
})

// Finalize and broadcast
const signedTx = evmChain.finalizeTransactionSigning({
  transaction,
  rsvSignatures: [rsvSignature],
})

const txHash = await evmChain.broadcastTx(signedTx)
```

## Key derivation

The MPC signs with child keys derived from its root key, and a child key is derived for a
purpose:

- `plain`: a key of a sender and a path, for signing a payload.
- `bidirectional`: a key of a sender and a path, for signing the transaction a bidirectional
  request asks for.
- `attestation`: one key per sender, with no path, that signs the response to a bidirectional
  request so the requesting contract can verify it.
- `system`: a key of a path alone, with no sender.

Key version 2 puts the purpose in the derivation path, so two purposes never share a key, even
for the same sender and path. This SDK derives and signs at key version 2 only, for every
purpose: any other key version throws. `@sig-net/signet.js` 0.6.x is the last release that
derives and signs at key version 1.

- `utils.cryptography.derivePublicKeyByPurpose` derives the key of any purpose and key version.
- `utils.cryptography.deriveAttestationPublicKey` derives the attestation key of a sender at a
  key version.
- `getDerivedPublicKey` of a contract and `deriveAddressAndPublicKey` of a chain adapter take
  the `purpose` after the key version.

```ts
import { constants, utils } from '@sig-net/signet.js'

const rootPublicKey = utils.cryptography.normalizeToUncompressedPubKey(
  constants.ROOT_PUBLIC_KEYS.TESTNET
)
const sender = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU'
const chainId = constants.KDF_CHAIN_IDS.SOLANA

const bidirectionalKey = utils.cryptography.derivePublicKeyByPurpose({
  rootPublicKey,
  purpose: constants.KEY_PURPOSES.BIDIRECTIONAL,
  chainId,
  keyVersion: constants.MPC_KEY_VERSION_2,
  sender,
  path: 'vault',
})

const attestationKey = utils.cryptography.deriveAttestationPublicKey(
  rootPublicKey,
  sender,
  chainId,
  constants.MPC_KEY_VERSION_2
)
```

The derivation format is specified by the MPC in
[account-derivation.md](https://github.com/sig-net/mpc/blob/develop/doc/account-derivation.md).

## Documentation

For detailed documentation, including:

- Getting started guide
- Chain-specific implementations
- MPC system overview
- Implementation guides
- API reference

Visit our [documentation site](https://docs.sig.network/).
