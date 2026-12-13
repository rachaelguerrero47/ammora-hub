"use client";

import { ConnectButton } from "@rainbow-me/rainbowkit";
import { useAccount, usePublicClient, useWalletClient } from "wagmi";
import { useState, useEffect } from "react";
import {
  giwaSepoliaAutoRouteDeployment,
  buildCreateAmmoraV4Launch,
  getAmmoraV4ConfigAtBlock,
  verifyAmmoraV4CoreAtBlock,
  AmmoraDataApiClient,
  AmmoraV4LaunchCurveClient,
} from "@ammora-protocol/sdk";
import { parseEther, erc20Abi } from "viem";

const dataApi = new AmmoraDataApiClient("https://ammora-giwa-sepolia-data.fly.dev");

export default function Home() {
  const { address, isConnected } = useAccount();
  const publicClient = usePublicClient();
  const { data: walletClient } = useWalletClient();

  const [page, setPage] = useState<"trade" | "create">("trade");
  const [configId, setConfigId] = useState("10");
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [createStatus, setCreateStatus] = useState("");

  const [launches, setLaunches] = useState<any[]>([]);
  const [selected, setSelected] = useState<any>(null);
  const [amount, setAmount] = useState("0.01");
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [quote, setQuote] = useState("");
  const [status, setStatus] = useState("");

  useEffect(() => {
    dataApi.getLaunches({ chainId: BigInt(91342) })
      .then((res) => setLaunches(res.items || []))
      .catch(console.error);
  }, []);

  async function handleCreate() {
    if (!publicClient || !walletClient || !address || !name || !symbol) return;
    setCreateStatus("Creating...");

    try {
      const contracts = giwaSepoliaAutoRouteDeployment.contracts.launch;
      const block = await publicClient.getBlockNumber();

      await verifyAmmoraV4CoreAtBlock(publicClient as any, {
        configRegistry: contracts.configRegistry,
        launchFactory: contracts.factory,
        graduationAdapter: contracts.graduationAdapter,
        feePolicy: contracts.feePolicy,
      }, block);

      const entry = await getAmmoraV4ConfigAtBlock(
        publicClient as any,
        contracts.configRegistry,
        BigInt(configId),
        block
      );

      if (!entry.enabled) throw new Error("Config disabled");

      const tx = buildCreateAmmoraV4Launch({
        name,
        symbol,
        metadataURI: "https://example.com/meta.json",
        creatorMetadataURI: "https://example.com/meta.json",
        tokenDecimals: entry.config.tokenDecimals,
      }, BigInt(configId), entry.config.poolCreationFee);

      const hash = await walletClient.sendTransaction({
        to: contracts.factory,
        data: tx.data,
        value: tx.value ?? 0n,
      });

      setCreateStatus(`Sent: ${hash.slice(0, 10)}...`);
      setName("");
      setSymbol("");
    } catch (e: any) {
      setCreateStatus("Error: " + (e.shortMessage || e.message));
    }
  }

  async function handleQuote() {
    if (!publicClient || !selected?.curve) return;
    setQuote("...");

    try {
      const contracts = giwaSepoliaAutoRouteDeployment.contracts.launch;
      const block = await publicClient.getBlockNumber();
      const client = new AmmoraV4LaunchCurveClient(publicClient as any, selected.curve, {
        configRegistry: contracts.configRegistry,
        launchFactory: contracts.factory,
        graduationAdapter: contracts.graduationAdapter,
        feePolicy: contracts.feePolicy,
      });

      const amountIn = side === "buy" ? parseEther(amount) : BigInt(amount);
      const q = await client.quoteExactInputAtBlock(amountIn, side === "sell", block);

      setQuote(
        side === "buy"
          ? `${q.amountOut.toString()} tokens`
          : `${(Number(q.amountOut) / 1e18).toFixed(6)} ETH`
      );
    } catch {
      setQuote("Error");
    }
  }

  async function handleSwap() {
    if (!publicClient || !walletClient || !address || !selected?.curve) return;
    setStatus("Sending...");

    try {
      const contracts = giwaSepoliaAutoRouteDeployment.contracts.launch;
      const client = new AmmoraV4LaunchCurveClient(publicClient as any, selected.curve, {
        configRegistry: contracts.configRegistry,
        launchFactory: contracts.factory,
        graduationAdapter: contracts.graduationAdapter,
        feePolicy: contracts.feePolicy,
      });

      const amountIn = side === "buy" ? parseEther(amount) : BigInt(amount);

      if (side === "sell") {
        const state = await client.getStateAtBlock(await publicClient.getBlockNumber());
        const token = state.baseToken as `0x${string}`;

        const allowance = await publicClient.readContract({
          address: token,
          abi: erc20Abi,
          functionName: "allowance",
          args: [address, selected.curve],
        });

        if (allowance < amountIn) {
          const approveHash = await walletClient.writeContract({
            address: token,
            abi: erc20Abi,
            functionName: "approve",
            args: [selected.curve, amountIn],
          });
          await publicClient.waitForTransactionReceipt({ hash: approveHash });
        }
      }

      const plan = await client.planSwapExactInput({
        includedAmountIn: amountIn,
        baseForQuote: side === "sell",
        allowPartialFill: false,
        slippageBps: 100,
        recipient: address,
        deadline: BigInt(Math.floor(Date.now() / 1000) + 600),
      });

      const hash = await walletClient.sendTransaction({
        to: plan.transaction.to,
        data: plan.transaction.data,
        value: plan.transaction.value ?? 0n,
      });

      setStatus("Sent");
    } catch {
      setStatus("Error");
    }
  }

  return (
    <div style={{
      minHeight: "100vh",
      backgroundImage: "url(/ammora-logo.png)",
      backgroundSize: "cover",
      backgroundPosition: "center",
      backgroundRepeat: "no-repeat",
      backgroundColor: "#0c0a09"
    }}>
      <div style={{ maxWidth: 1100, margin: "0 auto", padding: 24, background: "rgba(12, 10, 9, 0.75)", minHeight: "100vh" }}>
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 28 }}>
          <h1 style={{ margin: 0, color: "#f97316" }}>Ammora Hub</h1>
          <ConnectButton />
        </header>

        <div style={{ display: "flex", gap: 8, marginBottom: 24 }}>
          <button onClick={() => setPage("trade")} style={{ background: page === "trade" ? "#f97316" : "#44403c" }}>Trade</button>
          <button onClick={() => setPage("create")} style={{ background: page === "create" ? "#f97316" : "#44403c" }}>Create</button>
        </div>

        {page === "create" && (
          <div className="box" style={{ maxWidth: 440 }}>
            <h2>Create Token</h2>
            <input value={name} onChange={e => setName(e.target.value)} placeholder="Name" style={{ marginBottom: 12 }} />
            <input value={symbol} onChange={e => setSymbol(e.target.value)} placeholder="Symbol" style={{ marginBottom: 12 }} />
            <input value={configId} onChange={e => setConfigId(e.target.value)} placeholder="Config ID" style={{ marginBottom: 12 }} />
            <button onClick={handleCreate} disabled={!isConnected}>Create</button>
            <p>{createStatus}</p>
          </div>
        )}

        {page === "trade" && (
          <div style={{ display: "grid", gridTemplateColumns: "1fr 400px", gap: 20 }}>
            <div>
              <h2>Launches</h2>
              <div style={{ display: "grid", gap: 10 }}>
                {launches.length === 0 && <p>Loading...</p>}
                {launches.map((l: any) => (
                  <div
                    key={l.curve}
                    className="box"
                    onClick={() => setSelected(l)}
                    style={{
                      cursor: "pointer",
                      borderColor: selected?.curve === l.curve ? "#f97316" : "#292524"
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <div>
                        <strong>{l.name || "Token"}</strong>
                        <div style={{ fontSize: 13, color: "#a8a29e", marginTop: 4 }}>{l.symbol}</div>
                      </div>
                      <div style={{ fontSize: 12, color: "#78716c" }}>{l.curve.slice(0, 6)}...{l.curve.slice(-4)}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="box">
              {selected ? (
                <>
                  <h3>{selected.name || "Token"}</h3>
                  <div style={{ display: "flex", gap: 8, margin: "16px 0" }}>
                    <button onClick={() => setSide("buy")} style={{ flex: 1, background: side === "buy" ? "#f97316" : "#44403c" }}>Buy</button>
                    <button onClick={() => setSide("sell")} style={{ flex: 1, background: side === "sell" ? "#f97316" : "#44403c" }}>Sell</button>
                  </div>
                  <input value={amount} onChange={e => setAmount(e.target.value)} placeholder={side === "buy" ? "0.01 ETH" : "amount"} />
                  <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
                    <button onClick={handleQuote} style={{ flex: 1 }}>Quote</button>
                    <button onClick={handleSwap} disabled={!isConnected} style={{ flex: 1 }}>Swap</button>
                  </div>
                  <p>{quote}</p>
                  <p style={{ fontSize: 13, color: "#a8a29e" }}>{status}</p>
                </>
              ) : (
                <p style={{ color: "#78716c" }}>Select a launch</p>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
