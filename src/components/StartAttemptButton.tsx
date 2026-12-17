"use client";

import { getTestSeriesVariant } from "@/lib/assessment";
import { StartAssessmentButton } from "@/components/StartAssessmentButton";

export function StartAttemptButton({
    testId,
    isAdvancedFormat,
    label,
}: {
    testId: string;
    isAdvancedFormat: boolean;
    label?: string;
}) {
    return (
        <StartAssessmentButton
            variant={getTestSeriesVariant(isAdvancedFormat)}
            assessmentId={testId}
            label={label}
        />
    );
}
