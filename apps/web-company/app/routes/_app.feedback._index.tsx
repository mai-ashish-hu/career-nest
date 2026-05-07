import { useState } from 'react';
import { json, LoaderFunctionArgs, ActionFunctionArgs } from '@remix-run/node';
import { useLoaderData, Form, useActionData } from '@remix-run/react';
import { Star, AlertCircle, CheckCircle2 } from 'lucide-react';
import { api } from '@careernest/lib';
import { requireCompanyUserSession } from '../utils/company.server';

export const loader = async ({ params, request }: LoaderFunctionArgs) => {
    await requireCompanyUserSession(request);
    const url = new URL(request.url);
    const roundId = params.roundId || url.searchParams.get('roundId') || '';
    const participantId = url.searchParams.get('participantId') || '';
    
    return json({
        roundId,
        participantId,
        scorecard: {
            criteria: [
                { id: 'technical', name: 'Technical Skills', weight: 30 },
                { id: 'communication', name: 'Communication', weight: 20 },
                { id: 'problem_solving', name: 'Problem Solving', weight: 30 },
                { id: 'culture_fit', name: 'Culture Fit', weight: 20 },
            ],
            recommendations: ['strong_yes', 'yes', 'mixed', 'no', 'strong_no'],
            outcomes: ['pass', 'fail', 'hold'],
        },
        candidate: {
            name: 'Candidate',
            position: 'Interview',
            round: roundId ? 'Selected round' : 'Choose a feedback item',
        },
    });
};

export const action = async ({ request, params }: ActionFunctionArgs) => {
    if (request.method !== 'POST') {
        return json({ error: 'Method not allowed' }, { status: 405 });
    }

    const { token } = await requireCompanyUserSession(request);
    const formData = await request.formData();
    const roundId = String(formData.get('roundId') || params.roundId || '');
    const participantId = String(formData.get('participantId') || '');

    if (!roundId || !participantId) {
        return json({ error: 'Missing round or evaluator participant context.' }, { status: 400 });
    }

    const feedback = {
        participantId,
        status: 'submitted',
        recommendation: formData.get('recommendation') || 'mixed',
        roundOutcomeVote: formData.get('outcome') || 'hold',
        criteriaSnapshotJson: JSON.stringify({ source: 'company_feedback_form' }),
        ratingsJson: JSON.stringify(Object.fromEntries(
            Array.from(formData.entries())
                .filter(([key]) => key.startsWith('rating_'))
                .map(([key, value]) => [key.replace('rating_', ''), parseInt(value as string)])
        )),
        strengths: formData.get('strengths'),
        concerns: formData.get('concerns'),
        summary: formData.get('summary'),
        visibility: 'internal',
    };

    try {
        await api.interviewFeedback.createOrUpdateDraft(token, roundId, feedback);
        return json({ success: true, message: 'Feedback submitted successfully!' });
    } catch (error) {
        return json({ error: 'Failed to submit feedback' }, { status: 500 });
    }
};

type FeedbackActionData =
    | { success: boolean; message: string }
    | { error: string };

interface Criterion {
    id: string;
    name: string;
    weight: number;
}

export default function FeedbackForm() {
    const { roundId, participantId, scorecard, candidate } = useLoaderData<typeof loader>();
    const actionData = useActionData<typeof action>() as FeedbackActionData | undefined;
    const [selectedRatings, setSelectedRatings] = useState<Record<string, number>>({});
    const [selectedRecommendation, setSelectedRecommendation] = useState<string>('');
    const [selectedOutcome, setSelectedOutcome] = useState<string>('');

    const handleRatingChange = (criteriaId: string, rating: number) => {
        setSelectedRatings(prev => ({ ...prev, [criteriaId]: rating }));
    };

    const canSubmit = 
        Object.keys(selectedRatings).length === scorecard.criteria.length &&
        selectedRecommendation &&
        selectedOutcome;

    return (
        <div className="min-h-screen bg-gradient-to-br from-slate-50 to-slate-100">
            {/* Header */}
            <div className="border-b border-slate-200 bg-white shadow-sm">
                <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
                    <h1 className="text-3xl font-bold text-slate-900">Interview Feedback</h1>
                    <p className="mt-2 text-sm text-slate-600">
                        {candidate.name} • {candidate.position} • {candidate.round}
                    </p>
                </div>
            </div>

            {/* Alert Messages */}
            {actionData && 'success' in actionData && actionData.success && (
                <div className="mx-auto max-w-4xl px-4 py-4 sm:px-6 lg:px-8">
                    <div className="rounded-lg border border-green-200 bg-green-50 p-4 flex items-center gap-3">
                        <CheckCircle2 className="h-5 w-5 text-green-600" />
                        <p className="text-sm font-medium text-green-800">{actionData.message}</p>
                    </div>
                </div>
            )}

            {actionData && 'error' in actionData && (
                <div className="mx-auto max-w-4xl px-4 py-4 sm:px-6 lg:px-8">
                    <div className="rounded-lg border border-red-200 bg-red-50 p-4 flex items-center gap-3">
                        <AlertCircle className="h-5 w-5 text-red-600" />
                        <p className="text-sm font-medium text-red-800">{actionData.error}</p>
                    </div>
                </div>
            )}

            {/* Main Content */}
            <Form method="post" className="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
                <input type="hidden" name="roundId" value={roundId} />
                <input type="hidden" name="participantId" value={participantId} />
                <div className="space-y-8">
                    {/* Scorecard Section */}
                    <div className="rounded-lg border border-slate-200 bg-white p-8">
                        <h2 className="mb-6 text-xl font-bold text-slate-900">Rating Scorecard</h2>
                        
                        <div className="space-y-6">
                            {scorecard.criteria.map((criterion: Criterion) => (
                                <div key={criterion.id} className="border-b border-slate-200 pb-6 last:border-0">
                                    <div className="mb-4 flex items-center justify-between">
                                        <label className="font-medium text-slate-900">
                                            {criterion.name}
                                            <span className="ml-2 text-sm text-slate-500">({criterion.weight}% weight)</span>
                                        </label>
                                    </div>
                                    <div className="flex gap-2">
                                        {[1, 2, 3, 4, 5].map((rating) => (
                                            <button
                                                key={rating}
                                                type="button"
                                                onClick={() => handleRatingChange(criterion.id, rating)}
                                                className={`flex h-12 w-12 items-center justify-center rounded-lg border-2 transition-all ${
                                                    selectedRatings[criterion.id] === rating
                                                        ? 'border-blue-500 bg-blue-50'
                                                        : 'border-slate-200 hover:border-slate-300'
                                                }`}
                                            >
                                                <input
                                                    type="hidden"
                                                    name={`rating_${criterion.id}`}
                                                    value={selectedRatings[criterion.id] || 0}
                                                />
                                                <span className="flex items-center">
                                                    {rating === 5 && <Star className="h-5 w-5 fill-yellow-400 text-yellow-400" />}
                                                    {rating < 5 && <span className="text-sm font-semibold text-slate-600">{rating}</span>}
                                                </span>
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Recommendation Section */}
                    <div className="rounded-lg border border-slate-200 bg-white p-8">
                        <h2 className="mb-6 text-xl font-bold text-slate-900">Recommendation</h2>
                        
                        <div className="grid gap-3 sm:grid-cols-2">
                            {scorecard.recommendations.map((rec: string) => (
                                <label key={rec} className="flex items-center rounded-lg border-2 border-slate-200 p-4 cursor-pointer hover:border-blue-300 hover:bg-blue-50 transition-all"
                                    style={{
                                        borderColor: selectedRecommendation === rec ? '#3b82f6' : undefined,
                                        backgroundColor: selectedRecommendation === rec ? '#eff6ff' : undefined,
                                    }}
                                >
                                    <input
                                        type="radio"
                                        name="recommendation"
                                        value={rec}
                                        checked={selectedRecommendation === rec}
                                        onChange={(e) => setSelectedRecommendation(e.target.value)}
                                        className="h-4 w-4"
                                    />
                                    <span className="ml-3 font-medium text-slate-900 capitalize">
                                        {rec.replace('_', ' ')}
                                    </span>
                                </label>
                            ))}
                        </div>
                    </div>

                    {/* Outcome Section */}
                    <div className="rounded-lg border border-slate-200 bg-white p-8">
                        <h2 className="mb-6 text-xl font-bold text-slate-900">Interview Outcome</h2>
                        
                        <div className="grid gap-3 sm:grid-cols-3">
                            {scorecard.outcomes.map((outcome: string) => (
                                <label key={outcome} className="flex items-center rounded-lg border-2 border-slate-200 p-4 cursor-pointer hover:border-green-300 hover:bg-green-50 transition-all"
                                    style={{
                                        borderColor: selectedOutcome === outcome ? '#16a34a' : undefined,
                                        backgroundColor: selectedOutcome === outcome ? '#f0fdf4' : undefined,
                                    }}
                                >
                                    <input
                                        type="radio"
                                        name="outcome"
                                        value={outcome}
                                        checked={selectedOutcome === outcome}
                                        onChange={(e) => setSelectedOutcome(e.target.value)}
                                        className="h-4 w-4"
                                    />
                                    <span className="ml-3 font-medium text-slate-900 capitalize">
                                        {outcome}
                                    </span>
                                </label>
                            ))}
                        </div>
                    </div>

                    {/* Text Feedback Section */}
                    <div className="rounded-lg border border-slate-200 bg-white p-8 space-y-6">
                        <h2 className="text-xl font-bold text-slate-900">Feedback Notes</h2>

                        <div>
                            <label className="block text-sm font-medium text-slate-900 mb-2">
                                Strengths (Observable skills & behaviors)
                            </label>
                            <textarea
                                name="strengths"
                                rows={4}
                                placeholder="What did the candidate do well? What impressed you?"
                                className="w-full rounded-lg border border-slate-300 p-3 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200"
                            />
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-slate-900 mb-2">
                                Areas for Improvement
                            </label>
                            <textarea
                                name="concerns"
                                rows={4}
                                placeholder="What could they improve? What are your concerns?"
                                className="w-full rounded-lg border border-slate-300 p-3 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200"
                            />
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-slate-900 mb-2">
                                Summary
                            </label>
                            <textarea
                                name="summary"
                                rows={3}
                                placeholder="Brief overall assessment"
                                className="w-full rounded-lg border border-slate-300 p-3 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200"
                            />
                        </div>

                        <div>
                            <label className="block text-sm font-medium text-slate-900 mb-2">
                                Private Notes (For team only)
                            </label>
                            <textarea
                                name="privateNotes"
                                rows={3}
                                placeholder="Any internal notes or follow-up items"
                                className="w-full rounded-lg border border-slate-300 p-3 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-200"
                            />
                        </div>
                    </div>

                    {/* Submit Section */}
                    <div className="flex gap-4">
                        <button
                            type="submit"
                            disabled={!canSubmit}
                            className={`flex-1 rounded-lg px-6 py-3 font-semibold text-white transition-colors ${
                                canSubmit
                                    ? 'bg-blue-600 hover:bg-blue-700 cursor-pointer'
                                    : 'bg-slate-400 cursor-not-allowed'
                            }`}
                        >
                            Submit Feedback
                        </button>
                        <button
                            type="button"
                            className="rounded-lg border border-slate-300 px-6 py-3 font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                        >
                            Save as Draft
                        </button>
                    </div>
                </div>
            </Form>
        </div>
    );
}
