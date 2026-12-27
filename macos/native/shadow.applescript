-- The caller briefly marks the actual Office.js target. This ties both hosts
-- to the same object even in unsaved documents with identical slide/shape IDs.
on run argv
    set marker to item 1 of argv
    tell application id "com.microsoft.Powerpoint"
        set w to active window
        set sel to selection of w
        set selectionKind to selection type of sel
        if selectionKind is not selection type shapes and selectionKind is not selection type text then error "LS_SELECTION_CHANGED" number 7601
        -- A text caret still belongs to a shape. Resolve it through the current
        -- selection and compare the Office.js marker before touching its shadow.
        try
            set selectedRange to shape range of sel
            if (count of shapes of selectedRange) is not 1 then error "LS_SELECTION_CHANGED" number 7601
            if name of shape 1 of selectedRange is not marker then error "LS_SELECTION_CHANGED" number 7601
        on error
            error "LS_SELECTION_CHANGED" number 7601
        end try
        set page to slide of view of w
        set targetShape to shape marker of page
        set visible of shadow format of targetShape to true
        set shadow type of shadow format of targetShape to shadow14
        set shadow style of shadow format of targetShape to shadow style outer
        set fore color of shadow format of targetShape to {0, 0, 0}
        set transparency of shadow format of targetShape to 0.95
        set size of shadow format of targetShape to 102
        set offset X of shadow format of targetShape to 0
        set offset Y of shadow format of targetShape to 0
        set blur of shadow format of targetShape to 20
    end tell
    return "ok"
end run
