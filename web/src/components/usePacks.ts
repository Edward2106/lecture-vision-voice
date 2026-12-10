import { useQuery } from "@tanstack/react-query";
import { loadIndex, loadPack } from "@/lib/packs";

// Static files under /public are fetched in the browser only, so no server code is involved.
export const usePackIndex = () => useQuery({ queryKey: ["pack-index"], queryFn: loadIndex, networkMode: "always", retry: false });
export const usePack = (id: string) => useQuery({ queryKey: ["pack", id], queryFn: () => loadPack(id), networkMode: "always", retry: false });
