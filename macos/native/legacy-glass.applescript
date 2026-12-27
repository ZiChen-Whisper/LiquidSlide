-- Compatibility for presentations whose already-running Office.js dispatcher predates scanGlass.
-- This bridge only reads the live layer list and changes selection. Office still owns every write.
on windowKey(w)
    tell application id "com.microsoft.PowerPoint"
        return (full name of presentation of w as text) & (ASCII character 30) & (caption of w as text)
    end tell
end windowKey

on positionOf(w)
    tell application id "com.microsoft.PowerPoint"
        set pg to slide of view of w
        set sel to selection of w
        set layer to 0
        set labelText to ""
        if selection type of sel is in {selection type shapes, selection type text} then
            if (count of shapes of shape range of sel) is not 1 then return "MULTIPLE"
            set layer to z order position of shape range of sel
            set labelText to name of shape range of sel
        else if selection type of sel is selection type slides then
            if (count of slides of slide range of sel) is not 1 then return "MULTIPLE"
        end if
        return my cursorFor(slide index of pg, slide ID of pg, layer, labelText)
    end tell
end positionOf

on cursorFor(pg, sid, layer, labelText)
    if labelText contains (ASCII character 29) or labelText contains (ASCII character 31) then error "Invalid layer name"
    set d to ASCII character 31
    return (pg as text) & d & (sid as text) & d & (layer as text) & d & labelText
end cursorFor

on run argv
    with timeout of 10 seconds
        tell application id "com.microsoft.PowerPoint"
            if (count of slide show windows) > 0 or (count of document windows) is 0 then return "CHANGED"
            set w to active window
            set deck to presentation of w
            considering case
                if my windowKey(w) is not item 2 of argv then return "CHANGED"
                set initial to my positionOf(w)
                if initial is "MULTIPLE" then return initial
                if item 1 of argv is "candidates" then
                    set results to {initial}
                    set startPage to slide index of slide of view of w
                    set endPage to startPage
                    if item 3 of argv is "all" then
                        set startPage to 1
                        set endPage to count of slides of deck
                    end if
                    repeat with n from startPage to endPage
                        set pg to slide n of deck
                        set sid to slide ID of pg
                        set kinds to shape type of every shape of pg
                        repeat with i from 1 to count of kinds
                            if item i of kinds is in {shape type auto, shape type free form} then
                                set obj to shape i of pg
                                if fill format type of fill format of obj is fill picture then
                                    set end of results to my cursorFor(n, sid, i, name of obj)
                                end if
                            end if
                        end repeat
                    end repeat
                    if my windowKey(active window) is not item 2 of argv or my positionOf(w) is not initial then return "CHANGED"
                    set AppleScript's text item delimiters to ASCII character 29
                    return results as text
                end if
                if item 1 of argv is not "choose" or initial is not item 3 of argv then return "CHANGED"
                set n to item 4 of argv as integer
                set i to item 6 of argv as integer
                set pg to slide n of deck
                if (slide ID of pg as text) is not item 5 of argv then return "CHANGED"
                if i > 0 and (name of shape i of pg is not item 7 of argv) then return "CHANGED"
                if my windowKey(active window) is not item 2 of argv then return "CHANGED"
                if slide index of slide of view of w is not n then go to slide view of w number n
                if i > 0 then
                    select shape i of pg
                else
                    unselect selection of w
                end if
                return my positionOf(w)
            end considering
        end tell
    end timeout
end run
