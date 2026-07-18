import { env } from "@/env";

export function EdinetDbAttribution() {
  if (!env.EDINETDB_API_KEY) return null;

  return (
    <footer className="border-t px-4 py-3 text-center text-xs text-muted-foreground">
      データ提供:{" "}
      <a
        href="https://edinetdb.jp"
        target="_blank"
        rel="noreferrer"
        className="underline"
      >
        EDINET DB
      </a>
    </footer>
  );
}
