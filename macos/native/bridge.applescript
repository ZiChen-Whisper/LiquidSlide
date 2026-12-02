on run argv
    tell application id "com.microsoft.Powerpoint"
        if item 1 of argv is "refresh" then
            run VB macro macro name "LiquidSlideNative.ppam!LSRefresh" list of parameters {}
        else if item 1 of argv is "fill" then
            run VB macro macro name "LiquidSlideNative.ppam!LSFill" list of parameters {item 2 of argv, item 3 of argv, item 4 of argv}
        end if
    end tell
end run
