"use client"
import { Fragment, useState } from "react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import {
  ChevronRight,
  MapPin,
  Truck,
  Leaf,
  CheckCircle2,
  Clock,
  AlertTriangle,
  CircleDashed,
  LucideIcon,
  CirclePlus,
} from "lucide-react";
import { toast } from "sonner";
import { fmtTime } from "@/lib/logistics/engine";
import { useSiteModules } from "@/lib/modules/site-modules";
import { useModulesStore, type ModuleStatus } from "@/store/modules-store";
import type { ChecklistTaskStatus as TaskStatus } from "@/mock-data/modulesChecklist";

interface TaskStatusMeta {
  label: string;
  classes: string;
  icon: LucideIcon;
}

// Clicking a task's status steps it through this cycle.
const NEXT_STATUS: Record<TaskStatus, TaskStatus> = {
  pending: "in_progress",
  in_progress: "completed",
  completed: "blocked",
  blocked: "pending",
};

/* ------------------------------------------------------------------ */
/*  Presentation helpers                                              */
/* ------------------------------------------------------------------ */

const MODULE_STATUS_STYLES: Record<ModuleStatus, string> = {
  ready_for_transportation: "bg-slate-100 text-slate-700 border-slate-200",
  on_route: "bg-blue-50 text-blue-700 border-blue-200",
  delayed: "bg-amber-50 text-amber-700 border-amber-200",
  offloaded: "bg-purple-50 text-purple-700 border-purple-200",
  delivered: "bg-green-50 text-green-700 border-green-200",
};

const MODULE_STATUS_RAIL: Record<ModuleStatus, string> = {
  ready_for_transportation: "bg-slate-300",
  on_route: "bg-blue-500",
  delayed: "bg-amber-500",
  offloaded: "bg-purple-500",
  delivered: "bg-green-500",
};

const MODULE_STATUS_LABEL: Record<ModuleStatus, string> = {
  ready_for_transportation: "Ready for transport",
  on_route: "On route",
  delayed: "Delayed",
  offloaded: "Offloaded",
  delivered: "Delivered",
};

const TASK_STATUS_META: Record<TaskStatus, TaskStatusMeta> = {
  pending: { label: "Pending", classes: "bg-slate-100 text-slate-600 border-slate-200", icon: CircleDashed },
  in_progress: { label: "In progress", classes: "bg-blue-50 text-blue-700 border-blue-200", icon: Clock },
  completed: { label: "Completed", classes: "bg-green-50 text-green-700 border-green-200", icon: CheckCircle2 },
  blocked: { label: "Blocked", classes: "bg-red-50 text-red-700 border-red-200", icon: AlertTriangle },
};




/* ------------------------------------------------------------------ */
/*  Component                                                         */
/* ------------------------------------------------------------------ */

export default function ModuleInstallationTable(): React.JSX.Element {
  const modules = useSiteModules();
  const setTaskStatus = useModulesStore((s) => s.setTaskStatus);
  const resetData = useModulesStore((s) => s.reset);

  const cycleTask = (moduleId: string, taskId: string): void => {
    const module = modules.find((m) => m.id === moduleId);
    const task = module?.tasks.find((t) => t.id === taskId);
    if (!module || !task) return;
    const next = NEXT_STATUS[task.status];
    const allDone = module.tasks.every((t) => (t.id === taskId ? next : t.status) === "completed");
    const closes = allDone && module.properties.status === "offloaded";
    setTaskStatus(moduleId, taskId, next, closes);
    if (closes) toast.success(`${module.name} marked as delivered`, { description: "Every checklist task is complete." });
  };
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  const toggleRow = (id: string): void => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="w-full bg-white p-4">
      <div className="mb-5 flex items-end justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <p className="text-xs font-medium normal-case tracking-widest text-slate-400">
            Site logistics
          </p>
          <h1 className="mt-1 text-xl font-semibold text-slate-900">
            Module installation tracker
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {modules.length} modules &middot; click a row to view its checklist, click a task status to change it
          </p>
        </div>
        <div className="hidden shrink-0 items-center gap-3 text-xs text-slate-500 sm:flex">
          <button
            type="button"
            onClick={() => { resetData(); toast.info("Module data reset to the starting state"); }}
            className="rounded border border-slate-200 px-2 py-1 text-slate-600 hover:bg-slate-50"
          >
            Reset data
          </button>
          {(Object.entries(MODULE_STATUS_LABEL) as [ModuleStatus, string][]).map(([key, label]) => (
            <span key={key} className="flex items-center gap-1.5">
              <span className={`h-2 w-2 rounded-full ${MODULE_STATUS_RAIL[key]}`} />
              {label}
            </span>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <Table>
          <TableHeader>
            <TableRow className="bg-slate-50 hover:bg-slate-50">
              <TableHead className="w-8" />
              <TableHead className="text-xs font-medium uppercase tracking-wide text-slate-500">Module</TableHead>
              <TableHead className="text-xs font-medium uppercase tracking-wide text-slate-500">Location</TableHead>
              <TableHead className="text-xs font-medium uppercase tracking-wide text-slate-500">Supplier</TableHead>
              <TableHead className="text-xs font-medium uppercase tracking-wide text-slate-500">Transporter</TableHead>
              <TableHead className="text-xs font-medium uppercase tracking-wide text-slate-500">Scheduled</TableHead>
              <TableHead className="text-xs font-medium uppercase tracking-wide text-slate-500">Site ETA</TableHead>
              <TableHead className="text-xs font-medium uppercase tracking-wide text-slate-500">Status</TableHead>
              <TableHead className="text-xs font-medium uppercase tracking-wide text-slate-500">Checklist</TableHead>
              <TableHead className="text-right text-xs font-medium uppercase tracking-wide text-slate-500">CO&#8322;e (t)</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody >
            {modules.map((m) => {
              const module = { ...m, moduleId: m.id, moduleName: m.name };
              const isOpen = expanded.has(module.moduleId);
              const completedCount = module.tasksDone;
              const total = module.tasks.length;

              return (
                <Fragment key={module.moduleId}>
                  <TableRow
                    onClick={() => toggleRow(module.moduleId)}
                    className="cursor-pointer hover:bg-slate-50"
                  >
                    <TableCell className="py-3">
                      <ChevronRight
                        className={`h-4 w-4 text-slate-400 transition-transform ${isOpen ? "rotate-90" : ""}`}
                      />
                    </TableCell>
                    <TableCell className="py-3">
                      <div className="flex items-center gap-2.5">
                        {/* <span className="text-base leading-none">{module.icon}</span> */}
                        <div>
                          <p className="text-sm font-medium text-slate-900">{module.moduleName}</p>
                          <p className="font-mono text-[11px] text-slate-400">{module.moduleId}</p>
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="py-3">
                      <div className="flex items-center gap-1.5 text-sm text-slate-600">
                        <MapPin className="h-3.5 w-3.5 text-slate-400" />
                        {module.properties.city}, {module.properties.state}
                      </div>
                    </TableCell>
                    <TableCell className="py-3 text-sm text-slate-600">
                      {module.properties.supplier}
                    </TableCell>
                    <TableCell className="py-3">
                      <div className="flex items-center gap-1.5 text-sm text-slate-600">
                        <Truck className="h-3.5 w-3.5 text-slate-400" />
                        {module.properties.transporter}
                      </div>
                    </TableCell>
                    <TableCell className="py-3 font-mono text-sm text-slate-600">
                      {(module.properties.scheduledDate)}
                    </TableCell>
                    <TableCell className="py-3 text-sm text-slate-600">
                      <span className="font-mono">{fmtTime(module.etaMin)}</span>
                      <span className="ml-1.5 text-[11px] text-slate-400">
                        {module.etaSource === "arrived" ? "arrived" : module.etaSource === "planned" ? "route locked" : `slot ${fmtTime(module.transport.slotStartMin)}`}
                      </span>
                    </TableCell>
                    <TableCell className="py-3">
                      <Badge
                        variant="outline"
                        className={`font-normal ${MODULE_STATUS_STYLES[module.properties.status]}`}
                      >
                        {MODULE_STATUS_LABEL[module.properties.status]}
                      </Badge>
                    </TableCell>
                    <TableCell className="py-3">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full bg-slate-900"
                            style={{ width: `${total ? (completedCount / total) * 100 : 0}%` }}
                          />
                        </div>
                        <span className="text-xs text-slate-500">
                          {completedCount}/{total}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="py-3 text-right">
                      <div className="flex items-center justify-end gap-1.5 text-sm text-slate-600">
                        <Leaf className="h-3.5 w-3.5 text-slate-400" />
                        {module.properties.carbonFootprint.toFixed(1)}
                      </div>
                    </TableCell>
                  </TableRow>

                  {isOpen && (
                    <TableRow key={`${module.moduleId}-detail`} className="hover:bg-transparent">
                      <TableCell colSpan={10} className="bg-slate-50 p-0">
                        <div className="border-t border-slate-200 px-6 py-4">
                          <div className="mb-3 flex items-center justify-between">
                            <p className="text-xs font-medium normal-case tracking-wide text-slate-500">
                              Installation checklist for {module.moduleName}
                            </p>
                            <p className="font-mono text-[11px] text-slate-400">
                              {module.properties.departureLocation}
                            </p>
                          </div>

                          <div className="overflow-hidden rounded-md border border-slate-200 bg-white p-2">
                            <Table>
                              <TableHeader>
                                <TableRow className="bg-white hover:bg-white">
                                  <TableHead className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Task</TableHead>
                                  <TableHead className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Assigned to</TableHead>
                                  <TableHead className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Assigned</TableHead>
                                  <TableHead className="text-[11px] font-medium uppercase tracking-wide text-slate-400">ETA</TableHead>
                                  <TableHead className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Status</TableHead>
                                </TableRow>
                              </TableHeader>
                              <TableBody>
                                {module.tasks.map((task) => {
                                  const meta = TASK_STATUS_META[task.status];
                                  const Icon = meta.icon;
                                  return (
                                    <TableRow key={task.id} className="hover:bg-slate-50/60">
                                      <TableCell className="max-w-xs py-2.5 text-sm text-slate-700">
                                 
                                        {task.description}
                                      </TableCell>
                                      <TableCell className="py-2.5">
                                        <div className="flex items-start gap-2">
                                       
                                          <div>
                                            <p className="text-sm text-slate-800">{task.assignedTo.name}</p>
                                            <p className="text-[11px] text-slate-400">{task.assignedTo.jobTitle}</p>
                                          </div>
                                        </div>
                                      </TableCell>
                                      <TableCell className="py-2.5 font-mono text-xs text-slate-500">
                                       { (task.assignedDate)}
                                      </TableCell>
                                      <TableCell className="py-2.5 font-mono text-xs text-slate-500">
                                       { (task.etaDate)}
                                      </TableCell>
                                      <TableCell className="py-2.5">
                                        <button
                                          type="button"
                                          title="Click to change status"
                                          onClick={() => cycleTask(module.moduleId, task.id)}
                                        >
                                          <Badge
                                            variant="outline"
                                            className={`cursor-pointer gap-1 font-normal ${meta.classes}`}
                                          >
                                            <Icon className="h-3 w-3" />
                                            {meta.label}
                                          </Badge>
                                        </button>
                                      </TableCell>
                                    </TableRow>
                                  );
                                })}
                              </TableBody>
                            </Table>
                          </div>
                        </div>
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}