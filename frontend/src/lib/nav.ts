import { BarChart3, Building2, ClipboardList, FileSignature, Home, LayoutDashboard, MessagesSquare, Settings, Users, Wallet, Wrench } from 'lucide-react';
import type { Role } from './types';

const ALL: Role[] = ['admin', 'owner', 'broker', 'prospect', 'tenant', 'facility_manager'];
export const NAV: { href: string; label: string; icon: any; roles: Role[]; section: string }[] = [
  { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ALL, section: 'Overview' },
  { href: '/listings', label: 'Find a Home', icon: Home, roles: ALL, section: 'Overview' },
  { href: '/properties', label: 'Properties', icon: Building2, roles: ['admin', 'owner', 'broker', 'facility_manager'], section: 'Portfolio' },
  { href: '/inquiries', label: 'Inquiries & Visits', icon: MessagesSquare, roles: ['admin', 'owner', 'broker', 'prospect', 'tenant'], section: 'Leasing' },
  { href: '/applications', label: 'Applications', icon: ClipboardList, roles: ['admin', 'owner', 'broker', 'prospect', 'tenant'], section: 'Leasing' },
  { href: '/leases', label: 'Leases', icon: FileSignature, roles: ['admin', 'owner', 'broker', 'prospect', 'tenant'], section: 'Leasing' },
  { href: '/payments', label: 'Rent & Payments', icon: Wallet, roles: ['admin', 'owner', 'broker', 'tenant'], section: 'Finance' },
  { href: '/maintenance', label: 'Maintenance', icon: Wrench, roles: ALL.filter((r) => r !== 'prospect'), section: 'Operations' },
  { href: '/analytics', label: 'Analytics', icon: BarChart3, roles: ['admin', 'owner', 'broker'], section: 'Insights' },
  { href: '/users', label: 'User Management', icon: Users, roles: ['admin'], section: 'Admin' },
  { href: '/settings', label: 'Settings', icon: Settings, roles: ALL, section: 'Admin' },
];
export const navFor = (role?: Role) => NAV.filter((n) => role && n.roles.includes(role));
export const ROLE_LABEL: Record<Role, string> = { admin: 'Administrator', owner: 'Property Owner', broker: 'Broker', prospect: 'Prospective Tenant', tenant: 'Active Tenant', facility_manager: 'Facility Manager' };
