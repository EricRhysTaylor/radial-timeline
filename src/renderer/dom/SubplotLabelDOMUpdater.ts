/**
 * Radial Timeline Plugin for Obsidian — Subplot Label DOM Updater
 * Copyright (c) 2025 Eric Rhys Taylor
 * Licensed under the Radial Timeline Source-Available License. See LICENSE file for details.
 */

/**
 * Updates subplot label text without regenerating
 * Used when mode changes and labels need to be updated (e.g., "ALL SCENES" vs "MAIN PLOT")
 */
export function updateSubplotLabels(
    svg: SVGSVGElement,
    newLabels: Map<string, string>
): boolean {
    try {
        let updated = false;
        
        newLabels.forEach((newText, subplotName) => {
            // Find label elements for this subplot
            const labelElements = svg.querySelectorAll(`[data-subplot-name="${CSS.escape(subplotName)}"] textPath`);
            
            labelElements.forEach(element => {
                const currentText = element.textContent || '';
                
                if (currentText !== newText) {
                    element.textContent = newText; // SAFE: textContent used for plain text
                    updated = true;
                }
            });
        });
        
        return updated;
    } catch (error) {
        console.error('[SubplotLabelDOMUpdater] Failed to update subplot labels:', error);
        return false;
    }
}

