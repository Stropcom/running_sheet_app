/**
 * The "Time zone" field on the New / Edit Operation forms. Every time on the
 * operation's running sheets is written on this clock — Hobart time for a
 * Hobart operation — whoever types it and wherever they are
 * (shared/operationTimeZone.ts). Anyone who can edit the operation can change
 * it; times already written are not converted.
 */

import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { OPERATION_TIME_ZONES } from "@shared/operationTimeZone";

export function OperationTimeZoneField({
  value,
  onChange,
  note,
}: {
  value: string;
  onChange: (timeZone: string) => void;
  /** An extra line under the field (the edit form says what a change means). */
  note?: string;
}) {
  return (
    <div>
      <Label className="text-sm font-medium text-foreground mb-1.5 block">
        Time zone
      </Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {OPERATION_TIME_ZONES.map(z => (
            <SelectItem key={z.id} value={z.id}>
              {z.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <p className="text-xs text-foreground/70 mt-1.5">
        Every time on this operation's running sheets is written in this clock,
        on every device.
        {note ? ` ${note}` : ""}
      </p>
    </div>
  );
}
