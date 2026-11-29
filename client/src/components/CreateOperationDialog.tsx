/**
 * "New Operation" form — extracted out of Home.tsx so it can also be
 * launched from the operation picker in AddTargetDialog (every new target
 * now requires an operation; officers who don't have one yet create it
 * inline instead of leaving the Add Target flow). Only Operation Name is
 * required — PROMIS/IMS/Investigation Unit stay optional, matching Home.tsx's
 * original form exactly.
 */

import { useState } from "react";
import { trpc } from "@/lib/trpc";
import { useAuth } from "@/_core/hooks/useAuth";
import { OperationRegionFields } from "@/components/OperationRegionFields";
import { OperationTimeZoneField } from "@/components/OperationTimeZoneField";
import { deviceOperationTimeZone } from "@/lib/opTimeZone";
import { DEFAULT_COMMAND, type CommandCode } from "@shared/commands";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Fires once the operation is created — id + name for the caller to
   * auto-select it (e.g. in a picker) without a separate refetch. */
  onCreated: (operation: { id: number; name: string }) => void;
}

export function CreateOperationDialog({
  open,
  onOpenChange,
  onCreated,
}: Props) {
  const [name, setName] = useState("");
  const [promis, setPromis] = useState("");
  const [ims, setIms] = useState("");
  const [unit, setUnit] = useState("");
  const [restricted, setRestricted] = useState(false);
  // Starts on this device's own (Australian) clock, else Perth.
  const [timeZone, setTimeZone] = useState(() => deviceOperationTimeZone());
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const myCommand = (user?.command as CommandCode) ?? DEFAULT_COMMAND;
  const utils = trpc.useUtils();

  const createOp = trpc.operation.create.useMutation({
    onSuccess: ({ id }) => {
      // If the Operations list is still doing its FIRST load (a slow
      // connection, or a quick click), a plain invalidate does nothing — the
      // list in flight is waited for instead, and it was asked for before this
      // operation existed. So drop that request first, then ask again.
      void utils.operation.list
        .cancel()
        .then(() => utils.operation.list.invalidate());
      toast.success("Operation created");
      const createdName = name.trim();
      setName("");
      setPromis("");
      setIms("");
      setUnit("");
      setRestricted(false);
      onOpenChange(false);
      onCreated({ id, name: createdName });
    },
    onError: e => toast.error(e.message),
  });

  const handleCreate = () => {
    if (!name.trim()) return;
    createOp.mutate({
      name: name.trim(),
      promisNumber: promis.trim() || undefined,
      imsNumber: ims.trim() || undefined,
      investigationUnit: unit.trim() || undefined,
      timeZone,
      // Server checks admin; only sent when ticked so a non-admin never trips it.
      ...(restricted ? { restricted: true } : {}),
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={o => !createOp.isPending && onOpenChange(o)}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New Operation</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-3 py-2">
          <div>
            <label className="text-sm font-medium text-foreground mb-1.5 block">
              Operation Name <span className="text-destructive">*</span>
            </label>
            <Input
              value={name}
              onChange={e => setName(e.target.value.toUpperCase())}
              onKeyDown={e => e.key === "Enter" && handleCreate()}
              autoFocus
            />
          </div>
          <div>
            <label className="text-sm font-medium text-foreground mb-1.5 block">
              PROMIS Number{" "}
              <span className="text-muted-foreground font-normal">
                (optional)
              </span>
            </label>
            <Input value={promis} onChange={e => setPromis(e.target.value)} />
          </div>
          <div>
            <label className="text-sm font-medium text-foreground mb-1.5 block">
              IMS Number{" "}
              <span className="text-muted-foreground font-normal">
                (optional)
              </span>
            </label>
            <Input value={ims} onChange={e => setIms(e.target.value)} />
          </div>
          <div>
            <label className="text-sm font-medium text-foreground mb-1.5 block">
              Investigation Unit{" "}
              <span className="text-muted-foreground font-normal">
                (optional)
              </span>
            </label>
            <Input
              value={unit}
              onChange={e => setUnit(e.target.value)}
              onKeyDown={e => e.key === "Enter" && handleCreate()}
            />
          </div>
          <OperationTimeZoneField value={timeZone} onChange={setTimeZone} />
          <OperationRegionFields
            command={myCommand}
            restricted={restricted}
            canEdit={isAdmin}
            onRestricted={setRestricted}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            onClick={handleCreate}
            disabled={!name.trim() || createOp.isPending}
          >
            {createOp.isPending ? "Creating…" : "Create Operation"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
