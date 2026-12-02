-- The caller briefly marks the actual Office.js target. This ties both hosts
-- to the same object even in unsaved documents with identical slide/shape IDs.
on run argv
    set marker to item 1 of argv
    tell application id "com.microsoft.Powerpoint"
        set w to active window
        set sel to selection of w
        if selection type of sel is not selection type shapes then error "图形或选区已变化，请重新应用。"
        if (count of shapes of shape range of sel) is not 1 then error "请只选择一个图形。"
        if name of shape 1 of shape range of sel is not marker then error "PowerPoint 窗口或选区已切换。"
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
