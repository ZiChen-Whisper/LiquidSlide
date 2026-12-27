Attribute VB_Name = "LiquidSlideNative"
Option Explicit

Private ribbon As Office.IRibbonUI
Private labels() As String
Private keys() As String
Private entries As Long

Private Function RootPath() As String
    RootPath = Environ$("HOME") & "/Documents/LiquidSlideNative/"
End Function

Public Function FromHex(ByVal hex As String) As String
    Dim i As Long
    For i = 1 To Len(hex) Step 4
        FromHex = FromHex & ChrW(CLng("&H" & Mid$(hex, i, 4)))
    Next i
End Function

Public Function LSOneShape(ByVal sel As Selection) As Boolean
    Dim n As Long, f As Integer, language As String, message As String
    If sel.Type = ppSelectionShapes Then n = sel.ShapeRange.Count
    If n = 1 Then
        LSOneShape = True
        Exit Function
    End If
    On Error Resume Next
    f = FreeFile
    Open RootPath() & "ribbon-language.txt" For Input As #f
    Line Input #f, language
    Close #f
    On Error GoTo 0
    If n = 0 Then
        If Trim$(language) = "en" Then message = "Select one fillable shape first." Else message = FromHex("8bf75148900962e94e004e2a53ef586b5145768456fe5f623002")
    Else
        If Trim$(language) = "en" Then message = CStr(n) & " shapes selected. Keep one selected." Else message = FromHex("5f53524d90094e2d0020") & CStr(n) & FromHex("00204e2a56fe5f62ff0c8bf753ea4fdd75594e004e2a3002")
    End If
    MsgBox message, vbInformation, "LiquidSlide"
End Function

Public Sub LSLoad(ui As Office.IRibbonUI)
    Set ribbon = ui
    LSRefresh
End Sub

Public Sub LSRefresh()
    Dim f As Integer, row As String, fields() As String
    Dim n As Long
    On Error GoTo finished
    f = FreeFile
    Open RootPath() & "pins.txt" For Input As #f
    entries = 0
    Do Until EOF(f)
        Line Input #f, row
        fields = Split(row, "|")
        If UBound(fields) = 1 Then
            n = entries + 1
            ReDim Preserve labels(1 To n)
            ReDim Preserve keys(1 To n)
            keys(n) = fields(0)
            labels(n) = FromHex(fields(1))
            entries = n
        End If
    Loop
finished:
    On Error Resume Next
    If f <> 0 Then Close #f
    If Not ribbon Is Nothing Then ribbon.Invalidate
End Sub

Public Sub LSVisible(control As Office.IRibbonControl, ByRef result)
    result = CLng(control.Tag) <= entries
End Sub

Public Sub LSLabel(control As Office.IRibbonControl, ByRef result)
    If CLng(control.Tag) <= entries Then result = labels(CLng(control.Tag)) Else result = " "
End Sub

Public Sub LSGroupVisible(control As Office.IRibbonControl, ByRef result)
    result = entries > 0
End Sub

Public Sub LSClick(control As Office.IRibbonControl)
    Dim n As Long, f As Integer, path As String, sel As Selection, token As String
    n = CLng(control.Tag)
    If n < 1 Or n > entries Then Exit Sub
    On Error GoTo failed
    Set sel = ActiveWindow.Selection
    If Not LSOneShape(sel) Then Exit Sub
    Randomize
    token = Hex$(CLng(Timer * 100)) & "-" & Hex$(CLng(Rnd * 16777215))
    sel.ShapeRange(1).Tags.Add "LIQUIDSLIDE_PENDING", token
    path = RootPath() & "click-"
    f = FreeFile
    Open path & "pending" For Output As #f
    Print #f, keys(n)
    Print #f, token
    Print #f, CStr(ActiveWindow.View.Slide.SlideID)
    Print #f, CStr(sel.ShapeRange(1).Id)
    Print #f, LSWindowKey(ActiveWindow)
    Close #f
    f = 0
    On Error Resume Next
    Kill path & "ready"
    On Error GoTo failed
    Name path & "pending" As path & "ready"
    Exit Sub
failed:
    On Error Resume Next
    If f <> 0 Then Close #f
    MsgBox "LiquidSlide: select one fillable shape in the presentation.", vbInformation
End Sub

Private Function JobPath(ByVal job As String) As String
    If Len(job) <> 36 Or job Like "*[!0-9a-f-]*" Then Err.Raise 5
    JobPath = RootPath() & job & "/"
End Function

Private Sub Report(ByVal folder As String, ByVal msg As String)
    Dim f As Integer
    f = FreeFile
    Open folder & "result.txt" For Output As #f
    Print #f, msg
    Close #f
End Sub

Public Sub LSFill(ByVal job As String, ByVal marker As String, ByVal value As String)
    Dim folder As String, s As Shape, level As Long, msg As String
    On Error GoTo failed
    folder = JobPath(job)
    level = CLng(value)
    If level < -100 Or level > 100 Then Err.Raise 5
    Set s = ActiveWindow.Selection.ShapeRange(1)
    If ActiveWindow.Selection.ShapeRange.Count <> 1 Or s.Name <> marker Then Err.Raise 5
    s.Fill.UserPicture folder & "fill.png"
    s.PictureFormat.Brightness = 0.5 + CDbl(level) / 200
    Report folder, "ok"
    Exit Sub
failed:
    msg = CStr(Err.Number) & " " & Err.Description
    If Len(folder) > 0 Then Report folder, msg
End Sub
