import { useSystemNodeQuery } from "../api/queries";
import type { components } from "../api/schema";
import { time } from "../format";

type NodeHealth = components["schemas"]["NodeHealth"];

export function describeNodeHeartbeat(node: NodeHealth | undefined, error: boolean) {
  if (error) {
    return {
      value: "unavailable",
      label: "Node unavailable",
      detail: "Could not read node heartbeat",
    };
  }
  if (!node) {
    return { value: "unavailable", label: "Checking node", detail: "Waiting for node heartbeat" };
  }
  const last = node.heartbeat ? ` · last heartbeat ${time(node.heartbeat)}` : " · no heartbeat";
  return {
    value: node.up ? "connected" : "offline",
    label: node.up ? "Node online" : "Node offline",
    detail: `${node.state}${node.mode ? ` · ${node.mode}` : ""}${last}`,
  };
}

export function useNodeHeartbeat() {
  const query = useSystemNodeQuery();
  return {
    ...describeNodeHeartbeat(query.data, query.isError),
    up: !query.isError && query.data?.up === true,
  };
}
