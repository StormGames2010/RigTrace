# RigTrace auf Deutsch

**[Interaktive Demo öffnen](https://stormgames2010.github.io/RigTrace/)** · **[RigTrace.html herunterladen](https://github.com/StormGames2010/RigTrace/releases/latest/download/RigTrace.html)**

Mit RigTrace untersuchst du Roblox-Modelle und Places direkt im Browser. Die Dateien bleiben auf deinem Gerät. Das Werkzeug verändert deine Modelle nicht.

## Erster Test

Öffne nach dem Entpacken `index.html` oder die einzelne Datei `RigTrace.html`. Beim Beispiel **Atlas** fehlt die Verbindung zur rechten Hand. Klicke unter **Findings** auf **BROKEN_LINK** und danach auf **LOOSE_PART**. Die Ansicht zeigt die betroffene Stelle. Die Maus verschiebt die Karte, das Mausrad zoomt und **Fit** setzt die Ansicht zurück.

Ziehe anschließend ein Modell (`.rbxm`, `.rbxmx`) oder einen Place (`.rbxl`, `.rbxlx`) aus Roblox Studio in das Fenster. RigTrace erkennt das Format am Inhalt. Du kannst auch eine Binärdatei mit einem XML-Export vergleichen.

Über **Show repaired rig** wechselst du im Beispiel zum reparierten Handgelenk. **New only** zeigt nach einem Vergleich nur neue Befunde an. Der JSON-Bericht listet auch verschwundene Befunde auf. Umbenennungen oder gelöschte Teile können ebenfalls einen Befund verschwinden lassen. **PNG** speichert die aktuelle Kartenansicht ohne Objektpfade oder Skripttext.

| Ansicht | Nutzen |
| --- | --- |
| Findings | Prüfe ungültige Verweise, lose Teile, Verankerungen und doppelte Namen. |
| Instances | Suche nach Pfad oder Klasse, etwa Motor6D. |
| Groups | Finde zusammenhängende Teile. Bei der Suche werden einzelne Treffer angezeigt. |
| Scripts | Finde auch verschachtelte Skripte und Module. Prüfe ihren Inhalt in Studio. |
| Assets | Suche nach Asset-IDs und festen Versionen. Zugriffsrechte prüfst du in Studio. |
| Changes | Öffne zuerst die neuere Version und wähle über **Compare with…** die ältere. |

Du kannst die ältere Datei schon auswählen, während RigTrace die neuere noch lädt. Schlägt das Laden fehl, bleibt der letzte Bericht erhalten und der vorgemerkte Vergleich entfällt. Wenn du ein anderes Modell oder die Demo öffnest, bricht RigTrace ausstehende Vergleiche ab.

Klicke vor dem PNG-Export auf **Fit**, um die Mittelpunkte und beide Umrisse geänderter Teile ins Bild zu holen. Beim Auswählen eines anderen Teils bleibt der Ausschnitt gleich. Für kleine Änderungen in großen Places kannst du anschließend heranzoomen.

Beim Vergleich eines Einzelmodells mit einem Place sucht RigTrace ein gleichnamiges, eindeutiges Modell direkt unter Workspace. Der Vergleich und **New only** prüfen dann nur die Verbindungen innerhalb dieses Modells. Verweise nach außen können dort als fehlend erscheinen. Der Hauptbericht zeigt weiterhin die ganze aktuelle Datei. Verschobene oder umbenannte Objekte erscheinen als entfernt und hinzugefügt.

Wähle im reparierten Beispiel **Changes** und aktiviere **Size or rotation**. Klicke auf **RightHand**. Die Hand ist um 90° gedreht und schmaler geworden. Die gestrichelte gelbe Box zeigt die früheren Maße, die durchgezogene grüne die aktuellen. Beide liegen zum Vergleich am heutigen Mittelpunkt. Die Boxen zeigen die Abmessungen des Teils, auch bei komplexen Meshes. Bei fehlenden Maßen oder ungültiger Ausrichtung entfällt die jeweilige Box.

Suche unter **Changes** nach `size` oder `rotation`, um Größenänderungen und Drehungen am selben Ort zu finden. Die Maße stehen in der Reihenfolge X, Y, Z in Studs. Die kürzeste Drehung zwischen zwei gültigen Ausrichtungen erscheint in Grad (0–180°). Abweichungen unter 0,01° können durch Rundung entstehen. Fehlt eine gültige Matrix, entfällt die Winkelangabe. Im JSON enthält `changes[].geometry` beide Originalwerte unter `before` und `after`. Die neun Matrixwerte stehen zeilenweise im Bericht. Fehlende oder unvollständige Angaben erscheinen als `null`.

**Export JSON** enthält unter anderem Objektnamen, Pfade, Positionen, Größen, Drehungen und Asset-IDs. Prüfe den Bericht vor der Weitergabe. Der Quelltext von Skripten bleibt aus dem Bericht heraus. RigTrace führt keine Skripte aus und kann die Unbedenklichkeit eines Modells nicht bestätigen.

Bei mehr als 32 MiB lässt RigTrace die Einrückungen im JSON-Bericht weg. Ist die Datei dann immer noch größer als 32 MiB, erhältst du einen Hinweis und den vollständigen Download. Für Werkzeuge mit dieser Grenze kannst du ein kleineres Modell in Studio auswählen und einzeln exportieren.

Vergleiche etwa `rbxassetid://42&version=2` mit `rbxassetid://42&version=3`. **Changes** zeigt die geänderte Version. Führende Nullen bleiben beim Vergleich außer Betracht. **Assets** erkennt auch Schriftfamilien. Bei einer festen Version enthält der JSON-Eintrag das Feld `version`. In XML schreibst du das kaufmännische Und als `&amp;`.

Die Karte zeigt Mittelpunkte und unterstützte Verbindungen. Oberflächen und einige Constraints fehlen. Ob ein WeldConstraint aktiviert ist, speichert Studio in einem undokumentierten Feld. RigTrace wertet es nicht aus und behandelt diese Welds als aktiviert. Die Grenzen liegen bei 32 MiB, entpackt 256 MiB, 50.000 Instanzen und 128 Ebenen. Der Import weist ungültiges UTF-8 in XML, doppelte Eigenschaftsnamen und mehrere Eigenschaftsblöcke derselben Instanz zurück. [Technische Details und Tests](README.md)
