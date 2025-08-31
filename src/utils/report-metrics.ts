import type { ScanReport } from "../types/index.js";

export interface ReportMetrics {
	securityScore: number;
	recommendations: Array<string>;
}

export function calculateSecurityScore(report: ScanReport): number {
	const totalActions = report.totalActions;
	if (totalActions === 0) return 100;

	const pinnedPercentage = (report.totalPinned / totalActions) * 100;

	const pinnedScore = pinnedPercentage * 0.5;

	return Math.max(0, Math.min(100, Math.round(pinnedScore)));
}

export function generateRecommendations(report: ScanReport): Array<string> {
	const recommendations: Array<string> = [];
	const { totalActions, totalPinned } = report;

	const unpinnedCount = totalActions - totalPinned;
	if (unpinnedCount > 0) {
		recommendations.push(
			`⚠️  High Priority: ${unpinnedCount} unpinned action${unpinnedCount > 1 ? "s" : ""}. Run 'pinsha pin' to secure them.`,
		);
	}

	if (totalPinned > 0 && totalPinned < totalActions) {
		const pinnedPercentage = Math.round((totalPinned / totalActions) * 100);
		recommendations.push(
			`📊 Progress: ${pinnedPercentage}% of actions are pinned. Consider implementing an org-wide pinning policy.`,
		);
	}

	if (recommendations.length === 0) {
		recommendations.push("✅ Excellent! All actions are pinned and secure.");
	}

	return recommendations;
}

export function getMetrics(report: ScanReport): ReportMetrics {
	return {
		securityScore: calculateSecurityScore(report),
		recommendations: generateRecommendations(report),
	};
}

export function formatTimestamp(timestamp: string | Date): string {
	const date = typeof timestamp === "string" ? new Date(timestamp) : timestamp;
	return date.toISOString();
}

export function escapeMarkdown(text: string): string {
	return text.replace(/([\\`*_{}[\]()#+\-.!|])/g, "\\$1");
}

export function truncateText(text: string, maxLength: number): string {
	if (text.length <= maxLength) return text;
	return text.substring(0, maxLength - 3) + "...";
}
