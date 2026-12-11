"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Boxes,
  Gauge,
  History,
  ServerCog,
  Workflow,
} from "lucide-react";

const NAV = [
  { href: "/", label: "仪表盘", icon: Gauge },
  { href: "/workflows", label: "工作流", icon: Workflow },
  { href: "/runs", label: "运行历史", icon: History },
  { href: "/providers", label: "LLM Provider", icon: ServerCog },
];

export default function Sidebar() {
  const pathname = usePathname();

  return (
    <aside className="w-60 shrink-0 bg-sidebar text-slate-300 flex flex-col">
      <div className="flex items-center gap-3 px-6 h-16 border-b border-white/10">
        <div className="grid place-items-center w-9 h-9 rounded-lg bg-primary text-white shadow-lg shadow-blue-900/40">
          <Boxes size={20} />
        </div>
        <div>
          <div className="text-white font-semibold leading-tight">Nova Flow</div>
          <div className="text-[11px] text-slate-400 leading-tight">
            AI Workflow Console
          </div>
        </div>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1">
        {NAV.map(({ href, label, icon: Icon }) => {
          const active =
            href === "/" ? pathname === "/" : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors ${
                active
                  ? "bg-primary/90 text-white shadow-md shadow-blue-900/30"
                  : "hover:bg-white/5 hover:text-white"
              }`}
            >
              <Icon size={17} />
              {label}
            </Link>
          );
        })}
      </nav>

      <div className="px-6 py-4 border-t border-white/10 text-[11px] text-slate-500">
        Nova (Mojo) · PostgreSQL · Next.js
      </div>
    </aside>
  );
}
