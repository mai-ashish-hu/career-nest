import { useState } from 'react';
import { useLoaderData } from '@remix-run/react';
import { json, LoaderFunctionArgs } from '@remix-run/node';
import { Calendar, Clock, AlertCircle, CheckCircle2, FileText } from 'lucide-react';
import { api } from '@careernest/lib';
import { requireCompanyUserSession } from '../utils/company.server';

interface WorkbenchData {
    upcomingInterviews: Interview[];
    feedbackDue: FeedbackDue[];
    currentTab: string;
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
    const { token, user } = await requireCompanyUserSession(request);
    const url = new URL(request.url);
    const tab = url.searchParams.get('tab') || 'upcoming';

    const [interviewsRes, feedbackDueRes] = await Promise.all([
        api.interviewer.interviews(token, 'limit=50').catch(() => ({ data: [] })),
        api.interviewer.feedbackDue(token, 'limit=50').catch(() => ({ data: [] })),
    ]) as Array<{ data?: Array<Record<string, unknown>> }>;

    const upcomingInterviews = await Promise.all((interviewsRes.data || []).map(async (interview): Promise<Interview> => {
        const [prepRes, studentRes, driveRes] = await Promise.all([
            interview.$id ? api.interviewer.prep(token, String(interview.$id)).catch(() => null) : Promise.resolve(null),
            interview.studentId ? api.students.getById(token, String(interview.studentId)).catch(() => null) : Promise.resolve(null),
            interview.driveId ? api.drives.getById(token, String(interview.driveId)).catch(() => null) : Promise.resolve(null),
        ]);

        const prep = (prepRes as { data?: Record<string, unknown> } | null)?.data || {};
        const round = (prep.round as Record<string, unknown> | undefined) || {};
        const participants = Array.isArray(prep.participants)
            ? prep.participants as Array<Record<string, unknown>>
            : [];
        const assignedParticipant = participants.find((participant) => participant.userId === user.id);
        const student = (studentRes as { data?: Record<string, unknown> } | null)?.data || {};
        const drive = (driveRes as { data?: Record<string, unknown> } | null)?.data || {};

        return {
            $id: String(interview.$id || ''),
            roundId: String(interview.roundId || round.$id || ''),
            roomId: String(interview.roomId || ''),
            participantId: String(assignedParticipant?.$id || ''),
            studentName: String(student.name || 'Candidate'),
            studentEmail: String(student.email || ''),
            applicationPosition: String(drive.title || 'Interview'),
            driveTitle: String(drive.title || 'Drive'),
            round: {
                name: String(round.name || interview.roundName || 'Interview'),
                type: String(round.type || 'general'),
                sequence: Number(round.sequence || interview.roundSequence || 1),
            },
            scheduledAt: String(interview.scheduledAt || new Date().toISOString()),
            durationMinutes: Number(interview.durationMinutes || 60),
            timezone: String(interview.timezone || 'Asia/Kolkata'),
            status: String(interview.status || 'scheduled'),
        };
    }));

    const feedbackDue = (feedbackDueRes.data || []).map((feedback): FeedbackDue => ({
        $id: String(feedback.$id || ''),
        roundId: String(feedback.roundId || ''),
        studentName: String(feedback.studentName || 'Candidate'),
        applicationPosition: String(feedback.roundName || 'Interview'),
        driveTitle: String(feedback.driveTitle || ''),
        feedbackStatus: String(feedback.status || 'draft'),
        dueAt: String(feedback.feedbackDueAt || feedback.$updatedAt || new Date().toISOString()),
        overdue: Boolean(feedback.feedbackDueAt && new Date(String(feedback.feedbackDueAt)) < new Date()),
    }));

    return json<WorkbenchData>({
        upcomingInterviews,
        feedbackDue,
        currentTab: tab,
    });
};

interface Interview {
    $id: string;
    roundId: string;
    roomId: string;
    participantId: string;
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

interface FeedbackDue {
    $id: string;
    roundId: string;
    studentName: string;
    applicationPosition: string;
    driveTitle: string;
    feedbackStatus: string;
    dueAt: string;
    overdue: boolean;
}

export default function InterviewerWorkbench() {
    const { upcomingInterviews, feedbackDue, currentTab } = useLoaderData<typeof loader>() as WorkbenchData;
    const [activeTab, setActiveTab] = useState(currentTab || 'upcoming');
    const [selectedInterview, setSelectedInterview] = useState<Interview | null>(null);

    const tabs = [
        { id: 'upcoming', label: 'Upcoming', icon: Calendar, count: upcomingInterviews?.length || 0 },
        { id: 'active', label: 'Active', icon: Clock, count: 0 },
        { id: 'feedback-due', label: 'Feedback Due', icon: AlertCircle, count: feedbackDue?.length || 0 },
        { id: 'completed', label: 'Completed', icon: CheckCircle2, count: 0 },
    ];

    return (
        <div className="min-h-screen bg-gradient-to-br from-slate-50 to-slate-100">
            {/* Header */}
            <div className="border-b border-slate-200 bg-white shadow-sm">
                <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
                    <div className="flex items-center justify-between">
                        <div>
                            <h1 className="text-3xl font-bold text-slate-900">Interviewer Workbench</h1>
                            <p className="mt-2 text-sm text-slate-600">
                                Manage your interviews and feedback submissions
                            </p>
                        </div>
                        <div className="flex items-center gap-4">
                            <div className="text-right">
                                <p className="text-sm font-semibold text-slate-900">
                                    {feedbackDue?.filter((f: FeedbackDue) => f.overdue).length || 0} Overdue
                                </p>
                                <p className="text-xs text-red-600">feedback submissions</p>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Main Content */}
            <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
                {/* Tabs */}
                <div className="mb-8">
                    <div className="flex gap-2 border-b border-slate-200">
                        {tabs.map((tab) => {
                            const Icon = tab.icon;
                            return (
                                <button
                                    key={tab.id}
                                    onClick={() => setActiveTab(tab.id)}
                                    className={`flex items-center gap-2 border-b-2 px-4 py-3 font-medium transition-colors ${
                                        activeTab === tab.id
                                            ? 'border-blue-500 text-blue-600'
                                            : 'border-transparent text-slate-600 hover:text-slate-900'
                                    }`}
                                >
                                    <Icon className="h-4 w-4" />
                                    <span>{tab.label}</span>
                                    {tab.count > 0 && (
                                        <span className="ml-1 inline-flex h-5 w-5 items-center justify-center rounded-full bg-slate-200 text-xs font-semibold text-slate-700">
                                            {tab.count}
                                        </span>
                                    )}
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* Tab Content */}
                <div>
                    {activeTab === 'upcoming' && (
                        <div className="space-y-4">
                            {upcomingInterviews && upcomingInterviews.length > 0 ? (
                                upcomingInterviews.map((interview: Interview) => (
                                    <InterviewCardComponent
                                        key={interview.$id}
                                        interview={interview}
                                    />
                                ))
                            ) : (
                                <div className="rounded-lg border border-slate-200 bg-white p-8 text-center">
                                    <Calendar className="mx-auto h-12 w-12 text-slate-400" />
                                    <p className="mt-4 text-slate-600">No upcoming interviews</p>
                                </div>
                            )}
                        </div>
                    )}

                    {activeTab === 'feedback-due' && (
                        <div className="space-y-4">
                            {feedbackDue && feedbackDue.length > 0 ? (
                                feedbackDue.map((feedback: FeedbackDue) => (
                                    <FeedbackDueCardComponent
                                        key={feedback.$id}
                                        feedback={feedback}
                                    />
                                ))
                            ) : (
                                <div className="rounded-lg border border-slate-200 bg-white p-8 text-center">
                                    <CheckCircle2 className="mx-auto h-12 w-12 text-green-500" />
                                    <p className="mt-4 text-slate-600">All feedback submitted! 🎉</p>
                                </div>
                            )}
                        </div>
                    )}

                    {activeTab === 'completed' && (
                        <div className="rounded-lg border border-slate-200 bg-white p-8 text-center">
                            <FileText className="mx-auto h-12 w-12 text-slate-400" />
                            <p className="mt-4 text-slate-600">View your completed interviews here</p>
                        </div>
                    )}

                    {activeTab === 'active' && (
                        <div className="rounded-lg border border-slate-200 bg-white p-8 text-center">
                            <Clock className="mx-auto h-12 w-12 text-blue-500" />
                            <p className="mt-4 text-slate-600">Active interviews appear here during sessions</p>
                        </div>
                    )}
                </div>
            </div>
        </div>
    );
}

function InterviewCardComponent({ interview }: { interview: Interview }) {
    const scheduledTime = new Date(interview.scheduledAt);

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
                {/* Interview Info */}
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
                                : 'bg-slate-100 text-slate-800'
                        }`}>
                            {interview.status.replace('_', ' ')}
                        </span>
                    </div>

                    {/* Candidate Info */}
                    <div className="mb-4 space-y-2">
                        <div>
                            <p className="font-medium text-slate-900">{interview.studentName}</p>
                            <p className="text-sm text-slate-600">{interview.studentEmail}</p>
                        </div>
                        <div className="text-sm text-slate-600">
                            <p>{interview.applicationPosition}</p>
                            <p>{interview.driveTitle}</p>
                        </div>
                    </div>

                    {/* Schedule Info */}
                    <div className="flex flex-wrap gap-4 text-sm text-slate-600">
                        <div className="flex items-center gap-2">
                            <Calendar className="h-4 w-4" />
                            {scheduledTime.toLocaleDateString()}
                        </div>
                        <div className="flex items-center gap-2">
                            <Clock className="h-4 w-4" />
                            {scheduledTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </div>
                        <div className="flex items-center gap-2">
                            <AlertCircle className="h-4 w-4" />
                            {interview.durationMinutes} min
                        </div>
                    </div>
                </div>

                {/* Actions */}
                <div className="flex flex-col gap-2">
                    <a href={`/interviewer/interviews/${interview.$id}/prep`} className="rounded-lg bg-slate-100 px-4 py-2 text-center text-sm font-medium text-slate-900 hover:bg-slate-200">
                        View Prep
                    </a>
                    <a href={interview.roomId ? `/interview/${interview.roomId}` : `/interviews/${interview.$id}`} className="rounded-lg bg-blue-500 px-4 py-2 text-center text-sm font-medium text-white hover:bg-blue-600">
                        Join Room
                    </a>
                    <a href={`/feedback?roundId=${encodeURIComponent(interview.roundId)}&participantId=${encodeURIComponent(interview.participantId)}`} className="rounded-lg bg-green-100 px-4 py-2 text-center text-sm font-medium text-green-900 hover:bg-green-200">
                        Feedback
                    </a>
                </div>
            </div>
        </div>
    );
}

function FeedbackDueCardComponent({ feedback }: { feedback: FeedbackDue }) {
    const dueTime = new Date(feedback.dueAt);
    const isOverdue = feedback.overdue;

    return (
        <div className={`rounded-lg border-2 p-6 shadow-sm ${isOverdue ? 'border-red-200 bg-red-50' : 'border-yellow-200 bg-yellow-50'}`}>
            <div className="flex items-start justify-between">
                <div className="flex-1">
                    <h3 className="text-lg font-semibold text-slate-900">{feedback.studentName}</h3>
                    <p className="text-sm text-slate-600 mt-1">{feedback.applicationPosition}</p>
                    <p className="text-sm text-slate-600">{feedback.driveTitle}</p>
                    <p className={`mt-2 text-sm font-medium ${isOverdue ? 'text-red-600' : 'text-yellow-600'}`}>
                        Status: {feedback.feedbackStatus}
                    </p>
                </div>
                <div className="text-right">
                    <p className={`text-sm font-semibold ${isOverdue ? 'text-red-700' : 'text-yellow-700'}`}>
                        {isOverdue ? 'Overdue' : 'Due Soon'}
                    </p>
                    <p className="text-xs text-slate-600 mt-1">{dueTime.toLocaleDateString()}</p>
                    <a 
                        href={`/feedback?roundId=${encodeURIComponent(feedback.roundId)}`}
                        className={`mt-3 inline-block rounded px-3 py-1 text-sm font-medium text-white ${
                            isOverdue ? 'bg-red-600 hover:bg-red-700' : 'bg-yellow-600 hover:bg-yellow-700'
                        }`}
                    >
                        Submit Now
                    </a>
                </div>
            </div>
        </div>
    );
}
