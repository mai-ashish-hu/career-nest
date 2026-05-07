import { json, LoaderFunctionArgs } from '@remix-run/node';
import { useLoaderData } from '@remix-run/react';
import { useState } from 'react';
import { Filter, ChevronDown, Clock, AlertCircle, CheckCircle2 } from 'lucide-react';
import { SchedulingModal } from '../components/SchedulingModal';
import { api } from '@careernest/lib';
import { requireCompanyUserSession } from '../utils/company.server';

interface Pipeline {
    id: string;
    candidateName: string;
    candidateEmail: string;
    position: string;
    driveId: string;
    driveName: string;
    status: string;
    currentRound: {
        id: string;
        name: string;
        sequenceNumber: number;
        status: string;
    };
    feedbackStatus: {
        submitted: number;
        required: number;
        isComplete: boolean;
    };
    decision: string | null;
    createdAt: string;
    slaStatus: string;
    nextInterviewAt: string | null;
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
    const { token } = await requireCompanyUserSession(request);
    const response = await api.interviewPipelines
        .list(token, 'limit=100')
        .catch(() => ({ data: [] })) as { data?: Array<Record<string, unknown>> };

    const rawPipelines = response.data || [];
    const pipelines = await Promise.all(rawPipelines.map(async (pipeline): Promise<Pipeline> => {
        const [studentRes, driveRes] = await Promise.all([
            pipeline.studentId
                ? api.students.getById(token, String(pipeline.studentId)).catch(() => null)
                : Promise.resolve(null),
            pipeline.driveId
                ? api.drives.getById(token, String(pipeline.driveId)).catch(() => null)
                : Promise.resolve(null),
        ]);

        const student = (studentRes as { data?: Record<string, unknown> } | null)?.data || {};
        const drive = (driveRes as { data?: Record<string, unknown> } | null)?.data || {};
        const submitted = Number(pipeline.submittedFeedbackCount || 0);
        const required = Number(pipeline.requiredFeedbackCount || 0);

        return {
            id: String(pipeline.$id || pipeline.id || ''),
            candidateName: String(student.name || pipeline.studentName || 'Candidate'),
            candidateEmail: String(student.email || ''),
            position: String(drive.title || 'Interview pipeline'),
            driveId: String(pipeline.driveId || ''),
            driveName: String(drive.title || 'Drive'),
            status: String(pipeline.status || 'active'),
            currentRound: {
                id: String(pipeline.currentRoundId || ''),
                name: String(pipeline.currentRoundName || 'Interview'),
                sequenceNumber: Number(pipeline.currentRoundSequence || 1),
                status: String(pipeline.currentRoundStatus || pipeline.status || 'planned'),
            },
            feedbackStatus: {
                submitted,
                required,
                isComplete: required > 0 && submitted >= required,
            },
            decision: pipeline.decision && pipeline.decision !== 'pending' ? String(pipeline.decision) : null,
            createdAt: String(pipeline.$createdAt || pipeline.lastActivityAt || new Date().toISOString()),
            slaStatus: String(pipeline.slaStatus || 'on_track'),
            nextInterviewAt: pipeline.nextInterviewAt ? String(pipeline.nextInterviewAt) : null,
        };
    }));

    return json({ pipelines });
};

const getStatusIcon = (status: string) => {
    switch (status) {
        case 'scheduled':
            return <Clock className="h-4 w-4 text-blue-600" />;
        case 'feedback_pending':
            return <AlertCircle className="h-4 w-4 text-amber-600" />;
        case 'completed':
            return <CheckCircle2 className="h-4 w-4 text-green-600" />;
        default:
            return null;
    }
};

const getStatusBadge = (status: string) => {
    const styles: Record<string, string> = {
        active: 'bg-blue-100 text-blue-800',
        completed: 'bg-green-100 text-green-800',
        cancelled: 'bg-red-100 text-red-800',
        hold: 'bg-amber-100 text-amber-800',
    };
    return styles[status] || styles.active;
};

const getSLABadge = (slaStatus: string) => {
    const styles: Record<string, string> = {
        on_track: 'bg-green-100 text-green-800',
        at_risk: 'bg-amber-100 text-amber-800',
        breached: 'bg-red-100 text-red-800',
    };
    return styles[slaStatus] || styles.on_track;
};

const getDecisionBadge = (decision: string | null) => {
    if (!decision) return null;
    const styles: Record<string, string> = {
        selected: 'bg-green-100 text-green-800',
        rejected: 'bg-red-100 text-red-800',
        hold: 'bg-amber-100 text-amber-800',
    };
    return styles[decision] || styles.hold;
};

export default function PipelinesView() {
    const { pipelines } = useLoaderData<typeof loader>();
    const [expandedRow, setExpandedRow] = useState<string | null>(null);
    const [filterStatus, setFilterStatus] = useState<string>('all');
    const [filterDrive, setFilterDrive] = useState<string>('all');
    const [schedulingModal, setSchedulingModal] = useState<{
        isOpen: boolean;
        pipelineId: string;
        roundId: string;
        roundName: string;
        candidateName: string;
        position: string;
    }>({
        isOpen: false,
        pipelineId: '',
        roundId: '',
        roundName: '',
        candidateName: '',
        position: '',
    });

    const filteredPipelines = pipelines.filter(p => {
        const statusMatch = filterStatus === 'all' || p.status === filterStatus;
        const driveMatch = filterDrive === 'all' || p.driveId === filterDrive;
        return statusMatch && driveMatch;
    });

    const drives = Array.from(
        new Map(pipelines.map(p => [p.driveId || p.driveName, p.driveName])).entries()
    );

    return (
        <div className="min-h-screen bg-gradient-to-br from-slate-50 to-slate-100">
            {/* Header */}
            <div className="border-b border-slate-200 bg-white shadow-sm">
                <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
                    <h1 className="text-3xl font-bold text-slate-900">Interview Pipelines</h1>
                    <p className="mt-2 text-sm text-slate-600">Manage interview pipelines and track candidate progress</p>
                </div>
            </div>

            {/* Filters */}
            <div className="border-b border-slate-200 bg-white">
                <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                        <Filter className="h-5 w-5 text-slate-600" />
                        
                        <select
                            value={filterStatus}
                            onChange={(e) => setFilterStatus(e.target.value)}
                            className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200"
                        >
                            <option value="all">All Status</option>
                            <option value="active">Active</option>
                            <option value="completed">Completed</option>
                            <option value="cancelled">Cancelled</option>
                        </select>

                        <select
                            value={filterDrive}
                            onChange={(e) => setFilterDrive(e.target.value)}
                            className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200"
                        >
                            <option value="all">All Drives</option>
                            {drives.map(([driveId, driveName]) => (
                                <option key={driveId} value={driveId}>{driveName}</option>
                            ))}
                        </select>

                        <div className="ml-auto text-sm text-slate-600">
                            {filteredPipelines.length} results
                        </div>
                    </div>
                </div>
            </div>

            {/* Pipeline List */}
            <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
                <div className="space-y-4">
                    {filteredPipelines.map((pipeline) => (
                        <div key={pipeline.id} className="rounded-lg border border-slate-200 bg-white shadow-sm hover:shadow-md transition-shadow">
                            {/* Row Header */}
                            <button
                                onClick={() => setExpandedRow(expandedRow === pipeline.id ? null : pipeline.id)}
                                className="w-full px-6 py-4 text-left hover:bg-slate-50 transition-colors flex items-center justify-between"
                            >
                                <div className="flex flex-1 items-center gap-4">
                                    <ChevronDown
                                        className={`h-5 w-5 text-slate-400 transition-transform ${
                                            expandedRow === pipeline.id ? 'rotate-180' : ''
                                        }`}
                                    />
                                    
                                    <div className="min-w-0 flex-1">
                                        <p className="font-semibold text-slate-900">{pipeline.candidateName}</p>
                                        <p className="text-sm text-slate-600">{pipeline.position} • {pipeline.driveName}</p>
                                    </div>

                                    <div className="flex items-center gap-2">
                                        {getStatusIcon(pipeline.currentRound.status)}
                                        <span className="text-sm font-medium text-slate-700">
                                            {pipeline.currentRound.name}
                                        </span>
                                    </div>
                                </div>

                                <div className="ml-4 flex gap-2">
                                    <span className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-medium ${getStatusBadge(pipeline.status)}`}>
                                        {pipeline.status}
                                    </span>
                                    <span className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-medium ${getSLABadge(pipeline.slaStatus)}`}>
                                        {pipeline.slaStatus.replace('_', ' ')}
                                    </span>
                                    {pipeline.decision && (
                                        <span className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-medium ${getDecisionBadge(pipeline.decision)}`}>
                                            {pipeline.decision}
                                        </span>
                                    )}
                                </div>
                            </button>

                            {/* Expanded Details */}
                            {expandedRow === pipeline.id && (
                                <div className="border-t border-slate-200 bg-slate-50 px-6 py-6">
                                    <div className="grid gap-6 md:grid-cols-2">
                                        <div>
                                            <h3 className="text-sm font-semibold text-slate-900 mb-4">Candidate Info</h3>
                                            <div className="space-y-2 text-sm">
                                                <p><span className="text-slate-600">Email:</span> {pipeline.candidateEmail}</p>
                                                <p><span className="text-slate-600">Position:</span> {pipeline.position}</p>
                                                <p><span className="text-slate-600">Drive:</span> {pipeline.driveName}</p>
                                                <p><span className="text-slate-600">Applied:</span> {new Date(pipeline.createdAt).toLocaleDateString()}</p>
                                            </div>
                                        </div>

                                        <div>
                                            <h3 className="text-sm font-semibold text-slate-900 mb-4">Round Progress</h3>
                                            <div className="space-y-2 text-sm">
                                                <p><span className="text-slate-600">Current Round:</span> {pipeline.currentRound.name} (#{pipeline.currentRound.sequenceNumber})</p>
                                                <p><span className="text-slate-600">Status:</span> {pipeline.currentRound.status.replace(/_/g, ' ')}</p>
                                                <p><span className="text-slate-600">Feedback:</span> {pipeline.feedbackStatus.submitted}/{pipeline.feedbackStatus.required} submitted</p>
                                                {pipeline.nextInterviewAt && (
                                                    <p><span className="text-slate-600">Next Interview:</span> {new Date(pipeline.nextInterviewAt).toLocaleString()}</p>
                                                )}
                                            </div>
                                        </div>
                                    </div>

                                    {/* Action Buttons */}
                                    <div className="mt-6 flex gap-3">
                                        <button className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">
                                            View Details
                                        </button>
                                        <button
                                            onClick={() => setSchedulingModal({
                                                isOpen: true,
                                                pipelineId: pipeline.id,
                                                roundId: pipeline.currentRound.id,
                                                roundName: pipeline.currentRound.name,
                                                candidateName: pipeline.candidateName,
                                                position: pipeline.position,
                                            })}
                                            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
                                        >
                                            Schedule Interview
                                        </button>
                                        <button className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100">
                                            View Feedback
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    ))}
                </div>

                {filteredPipelines.length === 0 && (
                    <div className="text-center py-12">
                        <p className="text-slate-600">No pipelines found</p>
                    </div>
                )}
            </div>

            {/* Scheduling Modal */}
            <SchedulingModal
                isOpen={schedulingModal.isOpen}
                onClose={() => setSchedulingModal({ ...schedulingModal, isOpen: false })}
                pipelineId={schedulingModal.pipelineId}
                roundId={schedulingModal.roundId}
                roundName={schedulingModal.roundName}
                candidateName={schedulingModal.candidateName}
                position={schedulingModal.position}
            />
        </div>
    );
}
