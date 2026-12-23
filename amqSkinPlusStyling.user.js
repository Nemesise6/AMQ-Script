// ==UserScript==
// @name         AMQ Skin Plus × Styling
// @namespace    https://github.com/Nemesise6
// @version      1.0.0
// @description  Restyles the AMQ Skin Plus (Mxyuki) shop with the AMQ Styling look: translucent dark panels, thin white borders, square corners, grey hover, glowing blue selection. Leaves both scripts untouched.
// @author       Nemesise
// @match        https://animemusicquiz.com/*
// @grant        none
// @run-at       document-start
// @downloadURL  https://github.com/Nemesise6/AMQ-Script/raw/main/amqSkinPlusStyling.user.js
// @updateURL    https://github.com/Nemesise6/AMQ-Script/raw/main/amqSkinPlusStyling.user.js
// ==/UserScript==

(() => {
    "use strict";

    // AMQ Styling palette (values taken from its CSS)
    const S = {
        panel: "rgba(44, 44, 44, 0.5)",        // .floatingContainer
        panelSolid: "rgba(20, 20, 20, 0.88)",  // .modal-content
        inset: "rgba(0, 0, 0, 0.5)",           // chat, filters
        hover: "rgba(109, 109, 109, 0.4)",     // hover everywhere
        selected: "rgba(255, 255, 255, 0.2)",  // selected tab / avatar
        line: "#ffffff",                       // 1px borders
        lineSoft: "rgba(255, 255, 255, 0.35)",
        text: "#ffffff",
        muted: "#d9d9d9",
        accent: "var(--st-accent-active, rgba(6, 60, 209, 0.8))", // active button + glow (Styling accent color)
        accentSolid: "var(--st-accent-solid, #4273e5)",          // status bars
        focus: "var(--st-accent-focus, #228dff)",                // answer box focus glow
        outline: "-1px 0 black, 0 1px black, 1px 0 black, 0 -1px black",
    };

    const P = "amqas"; // Skin Plus CONFIG.prefix
    const W = "#storeWindow";
    const scope = `${W} #${P}-root`;

    const css = `
/* ---------- Skin Plus palette replaced by the Styling one ---------- */
#${P}-root, #${P}-gacha, #${P}-preview, #swRightColumn, .${P}-popover {
    --${P}-base: transparent !important;
    --${P}-glass: ${S.panel} !important;
    --${P}-panel: ${S.panel} !important;
    --${P}-panelHover: ${S.hover} !important;
    --${P}-inset: ${S.inset} !important;
    --${P}-border: ${S.lineSoft} !important;
    --${P}-borderStrong: ${S.line} !important;
    --${P}-text: ${S.text} !important;
    --${P}-muted: ${S.muted} !important;
    --${P}-accent: ${S.accent} !important;
    --${P}-accentHover: ${S.accentSolid} !important;
    --${P}-accentSoft: ${S.selected} !important;
}

/* the shop shows the blurred background, like the rest of Styling */
${W}.${P}-active { background-color: rgba(0, 0, 0, 0.4); backdrop-filter: blur(10px); }
${scope} { background: transparent !important; }

/* top bar and filter column */
${W} #${P}-nav { background: ${S.inset} !important; border-bottom: 1px solid ${S.line} !important; box-shadow: none !important; }
${W} #${P}-sidebar { background: ${S.inset} !important; border-right: 1px solid ${S.line} !important; }
${W} #${P}-close, ${W} .${P}-iconButton { border-radius: 0 !important; color: ${S.text} !important; }
${W} #${P}-close:hover, ${W} .${P}-iconButton:hover { background: ${S.hover} !important; }

/* tabs: square corners, white separators like .swTicketOptionButton */
${W} .${P}-tab { border-radius: 0 !important; color: ${S.muted} !important; transition: background-color 100ms ease-in-out !important; }
${W} .${P}-tab:hover { background: ${S.hover} !important; color: ${S.text} !important; }
${W} .${P}-tab.${P}-selected { background: ${S.selected} !important; color: ${S.text} !important; box-shadow: inset 0 -2px 0 ${S.line} !important; }
${W} .${P}-subTabs { border-radius: 0 !important; background: ${S.inset} !important; border: 1px solid ${S.line} !important; }
${W} .${P}-subTab { border-radius: 0 !important; }
${W} .${P}-subTab.${P}-selected { background: ${S.selected} !important; box-shadow: none !important; }
${W} .${P}-walletItem { border-radius: 0 !important; background: ${S.panel} !important; border: 1px solid ${S.line} !important; }

/* blocks, cards, tiles: translucent panel + thin white border */
${W} :is(.${P}-panel, .${P}-card, .${P}-tile, .${P}-summary, .${P}-lineChip, .${P}-focusChip, .${P}-stat,
        .${P}-historySession, .${P}-giftTarget, .${P}-friend, .${P}-pack, .${P}-table, .${P}-sectionHeader,
        .${P}-rateChips, .${P}-banner, .${P}-summonBanner, .${P}-countLine, .${P}-empty) {
    border-radius: 0 !important;
    background-color: ${S.panel} !important;
    border: 1px solid ${S.lineSoft} !important;
    backdrop-filter: blur(3px);
    transition: background-color 100ms ease-in-out, border-color 100ms ease-in-out !important;
}
${W} :is(.${P}-card, .${P}-tile, .${P}-lineChip, .${P}-focusChip, .${P}-friend, .${P}-pack):hover {
    background-color: ${S.hover} !important;
    border-color: ${S.line} !important;
    transform: none !important;
}
${W} :is(.${P}-tile, .${P}-card, .${P}-lineChip, .${P}-focusChip).${P}-selected {
    background-color: ${S.selected} !important;
    border-color: ${S.line} !important;
    box-shadow: 0 0 15px 1px ${S.accent} !important;
}
${W} .${P}-panelTitle { border-radius: 0 !important; background: ${S.inset} !important; border-bottom: 1px solid ${S.line} !important; }
${W} .${P}-banner { border-left: 3px solid ${S.line} !important; }
${W} .${P}-art, ${W} .${P}-characterArt, ${W} .${P}-summaryIcon, ${W} .${P}-lineChip > img,
${W} .${P}-rateThumb, ${W} .${P}-bulkRow > img { border-radius: 0 !important; }

/* rarity kept (Skin Plus colors), as a sharp outline */
${W} .${P}-tile.${P}-wishedTile { border-color: var(--${P}-wish) !important; }

/* inputs, chips, buttons */
${W} .${P}-input, ${W} .${P}-select, ${W} .${P}-textarea {
    border-radius: 0 !important; background: ${S.inset} !important;
    border: 1px solid ${S.lineSoft} !important; color: ${S.text} !important;
}
${W} .${P}-input:focus { border-color: ${S.line} !important; box-shadow: 0 0 15px 1px ${S.focus} !important; }
${W} .${P}-input::placeholder, ${W} .${P}-searchBox > .fa { color: ${S.muted} !important; }
${W} .${P}-chip, ${W} .${P}-btn, ${W} .${P}-pullButton {
    border-radius: 0 !important; background: transparent !important;
    border: 1px solid ${S.line} !important; color: ${S.text} !important; box-shadow: none !important;
    transition: background-color 100ms ease-in-out !important;
}
${W} .${P}-chip:hover, ${W} .${P}-btn:hover, ${W} .${P}-pullButton:hover { background: ${S.hover} !important; }
${W} .${P}-chip.${P}-selected { background: ${S.selected} !important; }
${W} :is(.${P}-btn-accent, .${P}-pullButtonMain) { background: ${S.accent} !important; box-shadow: 1px 0 15px 1px ${S.accent} !important; }
${W} :is(.${P}-btn-accent, .${P}-pullButtonMain):hover { background: ${S.accentSolid} !important; }
${W} .${P}-btn-danger { border-color: var(--${P}-danger) !important; color: var(--${P}-danger) !important; }
${W} .${P}-switch { border-radius: 0 !important; border: 1px solid ${S.line} !important; background: ${S.inset} !important; }
${W} .${P}-switch::after { border-radius: 0 !important; background: ${S.text} !important; }
${W} .${P}-switchInput:checked + .${P}-switch { background: ${S.accent} !important; }
${W} :is(.${P}-tierBadge, .${P}-baseTier, .${P}-pill, .${P}-newLabel, .${P}-wishButton, .${P}-pullCost,
        .${P}-packRibbon, .${P}-pickUp, .${P}-wishRibbon) { border-radius: 0 !important; }
${W} .${P}-bar, ${W} .${P}-bar > div { border-radius: 0 !important; }
${W} .${P}-bar > div { background: ${S.accentSolid} !important; }
${W} .${P}-newLabel { background: ${S.accentSolid} !important; }

/* text over images: black outline like the Styling video cover */
${W} :is(.${P}-cardName, .${P}-tileName, .${P}-breadcrumb, .${P}-summary h2, .${P}-bannerTitle, .${P}-previewName) {
    text-shadow: ${S.outline};
}
${W} .${P}-sectionTitle, ${W} .${P}-sectionHeader { color: ${S.muted} !important; }

/* inner windows (options, bulk buy, rates): like Styling's .modal-content */
${W} .${P}-popup, ${W} .${P}-dialog {
    border-radius: 0 0 6px 6px !important;
    background: ${S.panelSolid} !important;
    border: 1px solid ${S.line} !important;
    backdrop-filter: blur(8px);
    box-shadow: 0 0 10px 2px #000 !important;
}
${W} .${P}-dialogHeader { border-bottom: 1px solid ${S.line}; padding-bottom: 8px; }
${W} #${P}-overlay { background: rgba(0, 0, 0, 0.5) !important; }
${W} .${P}-rateHead { background: ${S.panelSolid} !important; }
.${P}-popover { border-radius: 0 !important; background: ${S.panelSolid} !important; border: 1px solid ${S.line} !important; color: ${S.text}; }

/* preview column on the right */
${W}.${P}-active #swRightColumn #swRightColumnBottom, ${W} #${P}-preview {
    background: ${S.inset} !important; border-left: 1px solid ${S.line} !important;
}
${W} #${P}-preview { border-bottom: 1px solid ${S.line} !important; }
${W}.${P}-active #swRightColumn :is(#swRightColumnAvatarImageContainer, #swRightColumnAvatarPoseContainer,
        #swRightColumnBonusContainer, .swRightColumnExtraInfoOuter, #swRightColumnLoreContainer,
        #swRightColumnActionButton, #swRightColumnAvatarChangeBackgroundButton, #swRightColumnAvatarToggleButton) {
    border-radius: 0 !important;
}
${W}.${P}-active #swRightColumn :is(#swRightColumnAvatarImageContainer, #swRightColumnAvatarPoseContainer,
        #swRightColumnBonusContainer, .swRightColumnExtraInfoOuter, #swRightColumnLoreContainer) {
    border: 1px solid ${S.lineSoft} !important; background: ${S.panel} !important;
}
${W}.${P}-active #swRightColumn #swRightColumActionButtonMainContainer { background: ${S.accent} !important; }
${W}.${P}-active #swRightColumn #swRightColumActionButtonMainContainer:hover { background: ${S.accentSolid} !important; }
${W}.${P}-active #swRightColumn #swRightColumnActionButton { box-shadow: 1px 0 15px 1px ${S.accent} !important; }

/* plain scrollbars */
${scope}, ${scope} * { scrollbar-color: rgba(255, 255, 255, 0.5) transparent !important; }
${scope} ::-webkit-scrollbar-track { background: transparent !important; }
${scope} ::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.5) !important; border: none !important; border-radius: 0 !important; }
`;

    // appended at the end of <head>, and moved back to last if Skin Plus injects its style later
    function mount() {
        let style = document.getElementById("skinPlusStyling");
        if (!style) {
            style = document.createElement("style");
            style.id = "skinPlusStyling";
            style.textContent = css;
        }
        if (document.head && document.head.lastElementChild !== style) document.head.appendChild(style);
    }

    const watch = () => {
        mount();
        new MutationObserver(() => {
            if (document.getElementById(`${P}-style`) && document.head.lastElementChild?.id !== "skinPlusStyling") mount();
        }).observe(document.head, { childList: true });
    };
    if (document.head) watch(); else document.addEventListener("DOMContentLoaded", watch, { once: true });
})();
