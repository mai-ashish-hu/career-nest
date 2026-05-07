import { NavLink } from '@remix-run/react';
import { cn } from '@careernest/ui';
import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { normalizeProfilePictureUrl } from '~/utils/student-profile';

interface SidebarLink {
    to: string;
    label: string;
    icon: ReactNode;
    external?: boolean;
}

export function Sidebar({
    links,
    isOpen,
    onClose,
    student,
}: {
    links: SidebarLink[];
    isOpen: boolean;
    onClose: () => void;
    student: {
        name: string;
        role: string;
        profilePicture?: string;
        currentYear?: string;
        headline?: string;
        completionScore?: number;
    };
}) {
    const [hasImageError, setHasImageError] = useState(false);
    const profilePicture = normalizeProfilePictureUrl(student.profilePicture);

    useEffect(() => {
        setHasImageError(false);
    }, [profilePicture]);

    const initials = student.name
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]?.toUpperCase() || '')
        .join('');

    return (
        <>
            {isOpen && (
                <div
                    className="fixed inset-0 z-40 bg-black/50 lg:hidden"
                    onClick={onClose}
                    aria-hidden="true"
                />
            )}

            <aside
                className={cn(
                    'fixed left-0 top-0 z-50 flex h-screen w-64 flex-col bg-surface-900 text-white transition-transform duration-200',
                    'lg:translate-x-0 lg:z-40',
                    isOpen ? 'translate-x-0' : '-translate-x-full'
                )}
            >
                {/* Logo */}
                <div className="flex items-center justify-between border-b border-white/10 px-4 py-4">
                    <img src="/logo.png" alt="CareerNest" className="h-8 w-auto" />
                    <button
                        onClick={onClose}
                        className="rounded-md p-1 text-surface-400 hover:text-white lg:hidden"
                        aria-label="Close menu"
                    >
                        <X size={18} />
                    </button>
                </div>

                {/* User info */}
                <div className="border-b border-white/10 px-4 py-3">
                    <div className="flex items-center gap-3">
                        {profilePicture && !hasImageError ? (
                            <img
                                src={profilePicture}
                                alt={student.name}
                                crossOrigin="anonymous"
                                onError={() => setHasImageError(true)}
                                className="h-9 w-9 rounded-lg object-cover"
                            />
                        ) : (
                            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-white/15 text-sm font-medium text-white">
                                {initials}
                            </div>
                        )}
                        <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-white">{student.name}</p>
                            <p className="truncate text-xs text-surface-400">
                                {student.currentYear || 'Student'}
                            </p>
                        </div>
                    </div>
                </div>

                {/* Nav links */}
                <nav className="flex-1 overflow-y-auto px-3 py-3 space-y-0.5 scrollbar-thin">
                    {links.map((link) => (
                        link.external ? (
                            <a
                                key={link.to}
                                href={link.to}
                                target="_blank"
                                rel="noreferrer"
                                onClick={onClose}
                                className="sidebar-link"
                            >
                                {link.icon}
                                <span>{link.label}</span>
                            </a>
                        ) : (
                            <NavLink
                                key={link.to}
                                to={link.to}
                                onClick={onClose}
                                className={({ isActive }: { isActive: boolean }) =>
                                    isActive ? 'sidebar-link-active' : 'sidebar-link'
                                }
                            >
                                {link.icon}
                                <span>{link.label}</span>
                            </NavLink>
                        )
                    ))}
                </nav>

                {/* Profile completion - only show if low */}
                {typeof student.completionScore === 'number' && student.completionScore < 80 && (
                    <div className="border-t border-white/10 px-4 py-3">
                        <div className="flex items-center justify-between text-xs text-surface-400">
                            <span>Profile</span>
                            <span>{student.completionScore}%</span>
                        </div>
                        <div className="mt-1.5 h-1 rounded-full bg-white/10">
                            <div
                                className="h-1 rounded-full bg-primary-500"
                                style={{ width: `${student.completionScore}%` }}
                            />
                        </div>
                    </div>
                )}
            </aside>
        </>
    );
}
