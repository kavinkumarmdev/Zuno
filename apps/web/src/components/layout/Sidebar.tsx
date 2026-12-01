import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  Package,
  Receipt,
  Bot,
  Building2,
  X,
  Smartphone,
  Calculator,
  FileSpreadsheet,
  ShieldCheck,
  Lock,
  Brain,
} from 'lucide-react';
import { useAuth } from '../../stores/auth-store';

interface SidebarProps {
  isOpen?: boolean;
  onClose?: () => void;
}

export const ERP_MODULES = [
  { id: 'ai', name: 'AI Copilot Center', path: '/ai', icon: Bot, highlight: true, badge: 'AI Core' },
  { id: 'ai-trainer', name: 'AI Model Trainer', path: '/ai-trainer', icon: Brain, badge: 'Train' },
  { id: 'attendance', name: 'Mobile Attendance', path: '/attendance', icon: Smartphone, badge: 'Daily' },
  { id: 'dashboard', name: 'Executive Dashboard', path: '/dashboard', icon: LayoutDashboard },
  { id: 'hr', name: 'HR & Employees', path: '/hr', icon: Users },
  { id: 'payroll', name: 'Payroll & Bonuses', path: '/payroll', icon: Calculator },
  { id: 'inventory', name: 'Inventory & Stock', path: '/inventory', icon: Package },
  { id: 'finance', name: 'Finance & Invoicing', path: '/finance', icon: Receipt },
  { id: 'imports', name: 'Excel & Resume Import', path: '/imports', icon: FileSpreadsheet },
  { id: 'users', name: 'Users & Biometrics', path: '/users', icon: ShieldCheck },
];

export const Sidebar: React.FC<SidebarProps> = ({ isOpen, onClose }) => {
  const { tenant, user } = useAuth();
  const role = (user?.userType || 'OWNER').toUpperCase();

  const isAdmin = role === 'OWNER' || role === 'ADMIN' || role === 'MANAGER';
  const isHr = isAdmin || role === 'HR_MANAGER';
  const isInv = isAdmin || role === 'INVENTORY_MANAGER';
  const isFin = isAdmin || role === 'FINANCE_MANAGER';

  const NAV_ITEMS = [
    {
      name: 'AI Copilot Center',
      path: '/ai',
      icon: Bot,
      highlight: true,
      badge: 'AI Core',
      visible: true,
    },
    {
      name: 'AI Model Trainer',
      path: '/ai-trainer',
      icon: Brain,
      badge: 'Train',
      visible: isAdmin || isHr || isInv || isFin,
    },
    {
      name: 'Mobile Attendance',
      path: '/attendance',
      icon: Smartphone,
      badge: 'Daily',
      visible: true,
    },
    {
      name: 'Executive Dashboard',
      path: '/dashboard',
      icon: LayoutDashboard,
      visible: true,
    },
    {
      name: 'HR & Employees',
      path: '/hr',
      icon: Users,
      visible: isHr,
    },
    {
      name: role === 'EMPLOYEE' ? 'My Payslips & Bonus' : 'Payroll & Bonuses',
      path: '/payroll',
      icon: Calculator,
      visible: true,
    },
    {
      name: 'Inventory & Stock',
      path: '/inventory',
      icon: Package,
      visible: isInv,
    },
    {
      name: 'Finance & Invoicing',
      path: '/finance',
      icon: Receipt,
      visible: isFin,
    },
    {
      name: 'Excel & Resume Import',
      path: '/imports',
      icon: FileSpreadsheet,
      visible: isHr || isInv,
    },
    {
      name: 'Users & Biometrics',
      path: '/users',
      icon: ShieldCheck,
      visible: isHr,
    },
  ].filter((item) => item.visible);

  return (
    <>
      {isOpen && (
        <div
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-40 lg:hidden"
          onClick={onClose}
        />
      )}

      <aside
        className={`fixed lg:static top-0 left-0 h-full w-64 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 z-50 flex flex-col transition-transform duration-300 ease-in-out ${
          isOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        {/* Brand Header */}
        <div className="h-16 px-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-600 flex items-center justify-center text-white shadow-xs font-bold text-base">
              Z
            </div>
            <div>
              <div className="font-bold text-base tracking-tight text-slate-900 dark:text-white flex items-center gap-1.5">
                Zuno <span className="text-blue-600 text-xs font-mono font-bold">AI ERP</span>
              </div>
              <div className="text-[10px] text-slate-400 font-medium tracking-wider uppercase">
                SaaS Multi-Tenant
              </div>
            </div>
          </div>
          {onClose && (
            <button
              onClick={onClose}
              className="lg:hidden p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Navigation Items */}
        <div className="flex-1 py-4 px-3 space-y-1 overflow-y-auto">
          <div className="px-3 pb-2 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
            Role Menu ({role})
          </div>

          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.path}
                to={item.path}
                onClick={onClose}
                className={({ isActive }) =>
                  `flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
                    isActive
                      ? item.highlight
                        ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-xs'
                        : 'bg-blue-50 dark:bg-blue-950/70 text-blue-600 dark:text-blue-400 font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-white'
                  }`
                }
              >
                <div className="flex items-center gap-3">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.name}</span>
                </div>
                {item.badge && (
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-600/15 text-blue-600 dark:text-blue-300 tracking-wider">
                    {item.badge}
                  </span>
                )}
              </NavLink>
            );
          })}
        </div>

        {/* Tenant Isolation Footer */}
        <div className="p-3 border-t border-slate-200 dark:border-slate-800">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-800 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5 truncate">
                <Building2 className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                <span className="truncate">{tenant?.tenantName || 'Zuno SaaS Cloud'}</span>
              </span>
              <span className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
            </div>
            <div className="text-[10px] text-slate-400 flex items-center justify-between">
              <span className="flex items-center gap-1">
                <Lock className="w-3 h-3 text-emerald-500" />
                Tenant Isolated
              </span>
              <span className="font-mono text-blue-600 dark:text-blue-400 font-bold">{role}</span>
            </div>
          </div>
        </div>
      </aside>
    </>
  );
};
