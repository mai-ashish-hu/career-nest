import { Calendar, Clock, User, FileText, AlertCircle, CheckCircle } from 'lucide-react';

function formatDistanceToNow(date: Date, options?: { addSuffix?: boolean }) {
    const diffMs = date.getTime() - Date.now();
    const absMs = Math.abs(diffMs);
    const units = [
        { label: 'day', ms: 24 * 60 * 60 * 1000 },
        { label: 'hour', ms: 60 * 60 * 1000 },
        { label: 'minute', ms: 60 * 1000 },
    ];
    const unit = units.find((item) => absMs >= item.ms) || units[units.length - 1];
    const value = Math.max(1, Math.round(absMs / unit.ms));
    const text = `${value} ${unit.label}${value === 1 ? '' : 's'}`;
    if (!options?.addSuffix) return text;
    return diffMs >= 0 ? `in ${text}` : `${text} ago`;
}

interface Interview {
    $id: string;
    roundId: string;
    studentName: string;
    studentEmail: string;
    applicationPosition: string;
    driveTitle: string;
    round: {
        name: string;
        type: string;
        sequence: number;
    };
    scheduledAt: string;
    durationMinutes: number;
    timezone: string;
    status: string;
}

interface InterviewCardProps {
    interview: Interview;
    onViewPrep: () => void;
    onOpenRoom: () => void;
}

export function InterviewCard({ interview, onViewPrep, onOpenRoom }: InterviewCardProps) {
    const scheduledTime = new Date(interview.scheduledAt);
    const now = new Date();
    const isUpcoming = scheduledTime > now;
    const startsIn = formatDistanceToNow(scheduledTime, { addSuffix: true });

    const getStatusColor = (status: string) => {
        switch (status) {
            case 'scheduled':
                return 'bg-blue-50 border-blue-200';
            case 'active':
                return 'bg-green-50 border-green-200';
            case 'no_show':
                return 'bg-red-50 border-red-200';
            default:
                return 'bg-slate-50 border-slate-200';
        }
    };

    return (
        <div className={`rounded-lg border-2 ${getStatusColor(interview.status)} p-6 shadow-sm hover:shadow-md transition-shadow`}>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                {/* Left: Interview Info */}
                <div className="md:col-span-2">
                    <div className="mb-4 flex items-start justify-between">
                        <div>
                            <h3 className="text-lg font-semibold text-slate-900">
                                Round {interview.round.sequence}: {interview.round.name}
                            </h3>
                            <p className="text-sm text-slate-600">{interview.round.type}</p>
                        </div>
                        <span className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold ${
                            interview.status === 'scheduled'
                                ? 'bg-blue-100 text-blue-800'
                                : interview.status === 'active'
                                ? 'bg-green-100 text-green-800'
                                : 'bg-slate-100 text-slate-800'
                        }`}>
                            {interview.status.replace('_', ' ')}
                        </span>
                    </div>

                    {/* Candidate Info */}
                    <div className="mb-4 space-y-2">
                        <div className="flex items-center gap-2">
                            <User className="h-4 w-4 text-slate-500" />
                            <div>
                                <p className="font-medium text-slate-900">{interview.studentName}</p>
                                <p className="text-sm text-slate-600">{interview.studentEmail}</p>
                            </div>
                        </div>
                        <div className="text-sm text-slate-600">
                            <p>📍 {interview.applicationPosition}</p>
                            <p>🏢 {interview.driveTitle}</p>
                        </div>
                    </div>

                    {/* Schedule Info */}
                    <div className="flex flex-wrap gap-4 text-sm">
                        <div className="flex items-center gap-2 text-slate-600">
                            <Calendar className="h-4 w-4" />
                            <span>{scheduledTime.toLocaleDateString()}</span>
                        </div>
                        <div className="flex items-center gap-2 text-slate-600">
                            <Clock className="h-4 w-4" />
                            <span>
                                {scheduledTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} {interview.timezone}
                            </span>
                        </div>
                        <div className="flex items-center gap-2 text-slate-600">
                            <AlertCircle className="h-4 w-4" />
                            <span>{interview.durationMinutes} minutes</span>
                        </div>
                    </div>

                    {isUpcoming && (
                        <p className="mt-2 text-sm font-medium text-blue-600">
                            Starting {startsIn}
                        </p>
                    )}
                </div>

                {/* Right: Actions */}
                <div className="flex flex-col gap-2">
                    <button
                        onClick={onViewPrep}
                        className="flex items-center justify-center gap-2 rounded-lg bg-slate-100 px-4 py-2 font-medium text-slate-900 hover:bg-slate-200 transition-colors"
                    >
                        <FileText className="h-4 w-4" />
                        View Prep
                    </button>
                    <button
                        onClick={onOpenRoom}
                        className="flex items-center justify-center gap-2 rounded-lg bg-blue-500 px-4 py-2 font-medium text-white hover:bg-blue-600 transition-colors"
                    >
                        <CheckCircle className="h-4 w-4" />
                        Join Room
                    </button>
                    <a
                        href={`/interviews/${interview.roundId}/feedback`}
                        className="flex items-center justify-center gap-2 rounded-lg bg-green-100 px-4 py-2 text-sm font-medium text-green-900 hover:bg-green-200 transition-colors"
                    >
                        📝 Feedback
                    </a>
                </div>
            </div>
        </div>
    );
}
