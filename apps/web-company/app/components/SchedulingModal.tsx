import { useEffect, useState } from 'react';
import { X, Calendar, Users, MapPin, Clock } from 'lucide-react';
import { api } from '@careernest/lib';

interface Participant {
    id: string;
    name: string;
    role: string;
}

interface Room {
    id: string;
    name: string;
    capacity: number;
}

interface SchedulingModalProps {
    isOpen: boolean;
    onClose: () => void;
    pipelineId: string;
    roundId?: string;
    roundName?: string;
    candidateName: string;
    position: string;
}

export function SchedulingModal({
    isOpen,
    onClose,
    pipelineId,
    roundId,
    roundName,
    candidateName,
    position,
}: SchedulingModalProps) {
    const [step, setStep] = useState<'select-round' | 'select-participants' | 'schedule-details'>('select-round');
    
    const [selectedRound, setSelectedRound] = useState<string>('');
    const [selectedParticipants, setSelectedParticipants] = useState<string[]>([]);
    const [scheduleDate, setScheduleDate] = useState<string>('');
    const [scheduleTime, setScheduleTime] = useState<string>('');
    const [selectedRoom, setSelectedRoom] = useState<string>('');
    const [notes, setNotes] = useState<string>('');
    const [submitError, setSubmitError] = useState<string>('');

    useEffect(() => {
        if (isOpen) {
            setSelectedRound(roundId || '');
            setSubmitError('');
        }
    }, [isOpen, roundId]);

    const rounds = roundId
        ? [{ id: roundId, name: roundName || 'Current Round', status: 'ready_to_schedule' }]
        : [];

    const participants: Participant[] = [
        { id: 'user-1', name: 'Alice Johnson', role: 'Interviewer' },
        { id: 'user-2', name: 'Bob Smith', role: 'Interviewer' },
        { id: 'user-3', name: 'Carol White', role: 'Hiring Manager' },
    ];

    const rooms: Room[] = [
        { id: 'room-1', name: 'Conference Room A', capacity: 4 },
        { id: 'room-2', name: 'Conference Room B', capacity: 6 },
        { id: 'room-3', name: 'Virtual Room 1', capacity: 10 },
    ];

    const handleNext = () => {
        if (step === 'select-round') {
            setStep('select-participants');
        } else if (step === 'select-participants') {
            setStep('schedule-details');
        }
    };

    const handleBack = () => {
        if (step === 'select-participants') {
            setStep('select-round');
        } else if (step === 'schedule-details') {
            setStep('select-participants');
        }
    };

    const handleSubmit = async () => {
        const selectedPanel = participants.filter((participant) => selectedParticipants.includes(participant.id));
        const schedulingData = {
            scheduledAt: `${scheduleDate}T${scheduleTime}:00+05:30`,
            timezone: 'Asia/Kolkata',
            durationMinutes: 60,
            interviewType: selectedRoom === 'room-3' ? 'careernest' : 'external',
            format: selectedRoom === 'room-3' ? 'video_call' : 'in_person',
            meetingLink: '',
            preparationNotes: notes,
            participants: selectedPanel.map((participant) => ({
                userId: participant.id,
                displayName: participant.name,
                role: participant.role === 'Hiring Manager' ? 'coordinator' : 'interviewer',
                isRequired: true,
                isEvaluator: participant.role !== 'Observer',
                feedbackRequired: participant.role !== 'Observer',
            })),
        };

        try {
            await api.interviewRounds.schedule('', selectedRound, schedulingData);
            onClose();
        } catch (error) {
            setSubmitError(error instanceof Error ? error.message : 'Failed to schedule interview');
        }
    };

    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50">
            <div className="mx-auto max-w-2xl w-full bg-white rounded-lg shadow-xl max-h-[90vh] overflow-y-auto">
                {/* Header */}
                <div className="sticky top-0 border-b border-slate-200 bg-white px-6 py-4 flex items-center justify-between">
                    <div>
                        <h2 className="text-2xl font-bold text-slate-900">Schedule Interview</h2>
                        <p className="text-sm text-slate-600 mt-1">
                            {candidateName} • {position}
                        </p>
                    </div>
                    <button
                        onClick={onClose}
                        className="text-slate-400 hover:text-slate-600"
                    >
                        <X className="h-6 w-6" />
                    </button>
                </div>

                {/* Content */}
                <div className="p-6">
                    {/* Progress Indicator */}
                    <div className="mb-8 flex items-center justify-between">
                        {(['select-round', 'select-participants', 'schedule-details'] as const).map(
                            (s, idx) => (
                                <div key={s} className="flex items-center">
                                    <div
                                        className={`flex h-10 w-10 items-center justify-center rounded-full font-semibold ${
                                            s === step
                                                ? 'bg-blue-600 text-white'
                                                : ['select-round', 'select-participants', 'schedule-details'].indexOf(s) <
                                                  ['select-round', 'select-participants', 'schedule-details'].indexOf(step)
                                                ? 'bg-green-600 text-white'
                                                : 'bg-slate-200 text-slate-600'
                                        }`}
                                    >
                                        {idx + 1}
                                    </div>
                                    {idx < 2 && (
                                        <div className={`h-1 w-12 mx-2 ${
                                            ['select-round', 'select-participants', 'schedule-details'].indexOf(s) <
                                            ['select-round', 'select-participants', 'schedule-details'].indexOf(step)
                                                ? 'bg-green-600'
                                                : 'bg-slate-200'
                                        }`} />
                                    )}
                                </div>
                            )
                        )}
                    </div>

                    {/* Step 1: Select Round */}
                    {step === 'select-round' && (
                        <div className="space-y-4">
                            <h3 className="text-lg font-semibold text-slate-900">Select Interview Round</h3>
                            <div className="space-y-3">
                                {rounds.length > 0 ? rounds.map(round => (
                                    <label
                                        key={round.id}
                                        className="flex items-center p-4 border-2 border-slate-200 rounded-lg cursor-pointer hover:border-blue-300 hover:bg-blue-50 transition-all"
                                        style={{
                                            borderColor: selectedRound === round.id ? '#3b82f6' : undefined,
                                            backgroundColor: selectedRound === round.id ? '#eff6ff' : undefined,
                                        }}
                                    >
                                        <input
                                            type="radio"
                                            name="round"
                                            value={round.id}
                                            checked={selectedRound === round.id}
                                            onChange={(e) => setSelectedRound(e.target.value)}
                                            className="h-4 w-4"
                                        />
                                        <div className="ml-4">
                                            <p className="font-medium text-slate-900">{round.name}</p>
                                            <p className="text-sm text-slate-600">Status: {round.status.replace(/_/g, ' ')}</p>
                                        </div>
                                    </label>
                                )) : (
                                    <p className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
                                        This pipeline does not have a schedulable current round yet.
                                    </p>
                                )}
                            </div>
                        </div>
                    )}

                    {/* Step 2: Select Participants */}
                    {step === 'select-participants' && (
                        <div className="space-y-4">
                            <h3 className="text-lg font-semibold text-slate-900">Select Interviewers</h3>
                            <p className="text-sm text-slate-600">Choose who will conduct this interview</p>
                            <div className="space-y-3 max-h-64 overflow-y-auto">
                                {participants.map(participant => (
                                    <label
                                        key={participant.id}
                                        className="flex items-center p-4 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50 transition-all"
                                    >
                                        <input
                                            type="checkbox"
                                            checked={selectedParticipants.includes(participant.id)}
                                            onChange={(e) => {
                                                if (e.target.checked) {
                                                    setSelectedParticipants([...selectedParticipants, participant.id]);
                                                } else {
                                                    setSelectedParticipants(
                                                        selectedParticipants.filter(id => id !== participant.id)
                                                    );
                                                }
                                            }}
                                            className="h-4 w-4"
                                        />
                                        <div className="ml-4 flex-1">
                                            <p className="font-medium text-slate-900">{participant.name}</p>
                                            <p className="text-sm text-slate-600">{participant.role}</p>
                                        </div>
                                        <Users className="h-4 w-4 text-slate-400" />
                                    </label>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Step 3: Schedule Details */}
                    {step === 'schedule-details' && (
                        <div className="space-y-6">
                            <h3 className="text-lg font-semibold text-slate-900">Schedule Details</h3>

                            {/* Date & Time */}
                            <div className="grid gap-4 sm:grid-cols-2">
                                <div>
                                    <label className="block text-sm font-medium text-slate-900 mb-2">
                                        <Calendar className="inline h-4 w-4 mr-2" />
                                        Interview Date
                                    </label>
                                    <input
                                        type="date"
                                        value={scheduleDate}
                                        onChange={(e) => setScheduleDate(e.target.value)}
                                        className="w-full rounded-lg border border-slate-300 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200"
                                    />
                                </div>

                                <div>
                                    <label className="block text-sm font-medium text-slate-900 mb-2">
                                        <Clock className="inline h-4 w-4 mr-2" />
                                        Interview Time
                                    </label>
                                    <input
                                        type="time"
                                        value={scheduleTime}
                                        onChange={(e) => setScheduleTime(e.target.value)}
                                        className="w-full rounded-lg border border-slate-300 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200"
                                    />
                                </div>
                            </div>

                            {/* Room Selection */}
                            <div>
                                <label className="block text-sm font-medium text-slate-900 mb-3">
                                    <MapPin className="inline h-4 w-4 mr-2" />
                                    Interview Room
                                </label>
                                <div className="space-y-2">
                                    {rooms.map(room => (
                                        <label
                                            key={room.id}
                                            className="flex items-center p-3 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50"
                                        >
                                            <input
                                                type="radio"
                                                name="room"
                                                value={room.id}
                                                checked={selectedRoom === room.id}
                                                onChange={(e) => setSelectedRoom(e.target.value)}
                                                className="h-4 w-4"
                                            />
                                            <span className="ml-3 font-medium text-slate-900">{room.name}</span>
                                            <span className="ml-auto text-sm text-slate-600">Capacity: {room.capacity}</span>
                                        </label>
                                    ))}
                                </div>
                            </div>

                            {/* Notes */}
                            <div>
                                <label className="block text-sm font-medium text-slate-900 mb-2">
                                    Additional Notes (Optional)
                                </label>
                                <textarea
                                    value={notes}
                                    onChange={(e) => setNotes(e.target.value)}
                                    placeholder="Any additional details for the interview..."
                                    rows={3}
                                    className="w-full rounded-lg border border-slate-300 px-3 py-2 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200"
                                />
                            </div>
                        </div>
                    )}
                </div>

                {/* Footer Actions */}
                {submitError && (
                    <div className="border-t border-red-100 bg-red-50 px-6 py-3 text-sm text-red-700">
                        {submitError}
                    </div>
                )}
                <div className="sticky bottom-0 border-t border-slate-200 bg-white px-6 py-4 flex justify-between">
                    <button
                        onClick={step === 'select-round' ? onClose : handleBack}
                        className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
                    >
                        {step === 'select-round' ? 'Cancel' : 'Back'}
                    </button>

                    <button
                        onClick={step === 'schedule-details' ? handleSubmit : handleNext}
                        disabled={
                            (step === 'select-round' && !selectedRound) ||
                            (step === 'select-participants' && selectedParticipants.length === 0) ||
                            (step === 'schedule-details' && (!scheduleDate || !scheduleTime || !selectedRoom))
                        }
                        className="rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white hover:bg-blue-700 transition-colors disabled:bg-slate-400 disabled:cursor-not-allowed"
                    >
                        {step === 'schedule-details' ? 'Schedule Interview' : 'Next'}
                    </button>
                </div>
            </div>
        </div>
    );
}
