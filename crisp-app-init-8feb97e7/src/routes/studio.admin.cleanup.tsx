import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Loader2, Play, RefreshCw, AlertTriangle, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { listCleanupRuns, triggerCleanupNow } from "@/backend/cleanup.functions";
import { toast } from "sonner";

export const Route = createFileRoute("/studio/admin/cleanup")({
  head: () => ({
    meta: [
      { title: "Cleanup runs — Studio admin" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: CleanupAdminPage,
});

function fmtTime(iso: string) {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
}

function fmtDuration(ms: number) {
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

function CleanupAdminPage() {
  const router = useRouter();
  const runsQ = useQuery({
    queryKey: ["cleanup-runs"],
    queryFn: () => listCleanupRuns(),
  });

  const trigger = useMutation({
    mutationFn: () => triggerCleanupNow(),
    onSuccess: (res) => {
      let parsed: Record<string, unknown> | null = null;
      try {
        parsed = JSON.parse(res.responseJson);
      } catch {
        parsed = null;
      }
      const skipped = Boolean(parsed && (parsed as { skipped?: boolean }).skipped);
      if (skipped) {
        toast.info("Cleanup skipped — another run holds the lock.");
      } else if (res.ok) {
        const deleted = (parsed as { deleted?: number } | null)?.deleted ?? 0;
        const scanned = (parsed as { scanned?: number } | null)?.scanned ?? 0;
        toast.success("Cleanup complete", {
          description: `Scanned ${scanned}, deleted ${deleted}.`,
        });
      } else {
        toast.error(`Cleanup failed (HTTP ${res.status})`);
      }
      runsQ.refetch();
    },
    onError: (e: Error) => {
      toast.error("Failed to trigger cleanup", { description: e.message });
    },
  });

  let parsedResp: Record<string, unknown> | null = null;
  if (trigger.data?.responseJson) {
    try {
      parsedResp = JSON.parse(trigger.data.responseJson);
    } catch {
      parsedResp = null;
    }
  }
  const skipped = Boolean(parsedResp && (parsedResp as { skipped?: boolean }).skipped);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight">
            Orphan cleanup runs
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Latest 50 runs of the scheduled R2 reconciliation job.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              runsQ.refetch();
              router.invalidate();
            }}
            disabled={runsQ.isFetching}
          >
            <RefreshCw className={`mr-2 h-4 w-4 ${runsQ.isFetching ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <Button
            size="sm"
            onClick={() => trigger.mutate()}
            disabled={trigger.isPending}
            className="bg-foreground text-background hover:bg-foreground/90"
          >
            {trigger.isPending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Play className="mr-2 h-4 w-4" />
            )}
            Run cleanup now
          </Button>
        </div>
      </header>

      {trigger.data && (
        <Card className="p-4">
          <div className="flex items-start gap-3">
            {skipped ? (
              <AlertTriangle className="mt-0.5 h-5 w-5 text-amber-500" />
            ) : trigger.data.ok ? (
              <CheckCircle2 className="mt-0.5 h-5 w-5 text-emerald-500" />
            ) : (
              <AlertTriangle className="mt-0.5 h-5 w-5 text-destructive" />
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <p className="text-sm font-medium">
                  {skipped
                    ? "Skipped — another run holds the lock"
                    : trigger.data.ok
                      ? "Run completed"
                      : `Run failed (HTTP ${trigger.data.status})`}
                </p>
                <Badge variant="secondary" className="text-[10px]">
                  {trigger.data.tookMs} ms
                </Badge>
              </div>
              <pre className="mt-2 max-h-64 overflow-auto rounded-md bg-muted/60 p-3 text-xs">
                {parsedResp ? JSON.stringify(parsedResp, null, 2) : trigger.data.responseJson}
              </pre>
            </div>
          </div>
        </Card>
      )}

      {trigger.error && (
        <Card className="border-destructive/40 p-4 text-sm text-destructive">
          {(trigger.error as Error).message}
        </Card>
      )}

      <Card className="overflow-hidden">
        {runsQ.isLoading ? (
          <div className="flex items-center justify-center py-16 text-muted-foreground">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading runs…
          </div>
        ) : runsQ.error ? (
          <div className="p-6 text-sm text-destructive">
            {(runsQ.error as Error).message}
          </div>
        ) : (runsQ.data ?? []).length === 0 ? (
          <div className="p-10 text-center text-sm text-muted-foreground">
            No runs recorded yet.
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Ran at</TableHead>
                <TableHead className="text-right">Scanned</TableHead>
                <TableHead className="text-right">Deleted</TableHead>
                <TableHead className="text-right">Duration</TableHead>
                <TableHead className="text-right">Errors</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(runsQ.data ?? []).map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-mono text-xs">
                    {fmtTime(r.ran_at)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {r.scanned}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {r.deleted}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {fmtDuration(r.duration_ms)}
                  </TableCell>
                  <TableCell className="text-right">
                    {r.errorCount > 0 ? (
                      <Badge variant="destructive">{r.errorCount}</Badge>
                    ) : (
                      <span className="text-muted-foreground">0</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
