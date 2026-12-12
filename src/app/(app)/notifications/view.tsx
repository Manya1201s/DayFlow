"use client";

import { Bell, BellOff } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import type { Notification } from "@/components/app-shell";
import { useAction, useApi } from "@/components/providers";
import { Badge, Button, cx, EmptyState, ErrorState, PageHeader, Skeleton } from "@/components/ui";
import { api } from "@/lib/client/api";

const SIZE = 30;

export function NotificationsView() {
  const [page, setPage] = useState(0);
  const { data, error, refetch } = useApi<{ items: Notification[]; unread: number }>(`notifications?limit=${SIZE}&offset=${page * SIZE}`);
  const read = useAction((id: string | null) => api("notifications/read", "POST", { id }));

  return (
    <>
      <PageHeader title="Notifications" icon={<Bell size={22} />} subtitle={data && `${data.unread} unread`}>
        <Button disabled={!data?.unread} onClick={() => read.mutate(null)}>Mark all read</Button>
        <Link href="/settings#notifications" className="text-sm text-accent hover:underline">Preferences</Link>
      </PageHeader>
      {error ? <ErrorState error={error} retry={refetch} /> : !data ? <Skeleton /> : (
        <>
          <ul className="card divide-y divide-line overflow-hidden">
            {data.items.map((n) => (
              <li key={n.id} className={cx("flex flex-wrap items-center gap-3 p-3 text-sm", !n.read_at && "bg-accent-soft/50")}>
                <div className="min-w-0 flex-1">
                  <Link href={n.link} className="font-medium hover:underline">{n.title}</Link>
                  <p className="text-xs text-muted">{n.body} · {new Date(n.created_at).toLocaleString()}</p>
                </div>
                <Badge>{n.type}</Badge>
                {!n.read_at && <Button small variant="ghost" onClick={() => read.mutate(n.id)}>Mark read</Button>}
              </li>
            ))}
            {data.items.length === 0 && <li><EmptyState icon={<BellOff size={26} />} title="No notifications" /></li>}
          </ul>
          <div className="mt-3 flex gap-2">
            <Button disabled={page === 0} onClick={() => setPage(page - 1)}>Newer</Button>
            <Button disabled={data.items.length < SIZE} onClick={() => setPage(page + 1)}>Older</Button>
          </div>
        </>
      )}
    </>
  );
}
