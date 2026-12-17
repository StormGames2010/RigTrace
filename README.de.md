# RigTrace auf Deutsch

**[Interaktive Demo öffnen](https://stormgames2010.github.io/RigTrace/)** · **[RigTrace.html herunterladen](https://github.com/StormGames2010/RigTrace/releases/latest/download/RigTrace.html)**

Mit RigTrace untersuchst du Roblox-Modelle und Places direkt im Browser. Die Dateien bleiben auf deinem Gerät. Das Werkzeug verändert deine Modelle nicht.

## Erster Test

Öffne nach dem Entpacken `index.html` oder die einzelne Datei `RigTrace.html`. Beim Beispiel **Atlas** fehlt die Verbindung zur rechten Hand. Klicke unter **Findings** auf **BROKEN_LINK** und danach auf **LOOSE_PART**. Die Ansicht zeigt die betroffene Stelle. Die Maus verschiebt die Karte, das Mausrad zoomt und **Fit** setzt die Ansicht zurück.

Ziehe anschließend einen XML-Export aus Roblox Studio in das Fenster. Nutze `.rbxmx` für Modelle und `.rbxlx` für Places. Binäre Dateien wie `.rbxm` werden nicht unterstützt. Umbenennen ändert das Format nicht.

Über **Show repaired rig** wechselst du im Beispiel zum reparierten Handgelenk. **New only** zeigt nach einem Vergleich nur neue Befunde an. Der JSON-Bericht listet auch verschwundene Befunde auf. Umbenennungen oder gelöschte Teile können ebenfalls einen Befund verschwinden lassen. **PNG** speichert die aktuelle Kartenansicht ohne Objektpfade oder Skripttext.

| Ansicht | Nutzen |
| --- | --- |
| Findings | Prüfe ungültige Verweise, lose Teile, Verankerungen und doppelte Namen. |
| Instances | Suche nach Pfad oder Klasse, etwa Motor6D. |
| Groups | Finde zusammenhängende Teile. Bei der Suche werden einzelne Treffer angezeigt. |
| Scripts | Finde auch verschachtelte Skripte und Module. Prüfe ihren Inhalt in Studio. |
| Assets | Suche nach erkannten Asset-IDs. Zugriffsrechte prüfst du in Studio. |
| Changes | Öffne zuerst die neuere Version und wähle über **Compare with…** die ältere. |

Beim Vergleich eines Einzelmodells mit einem Place sucht RigTrace ein gleichnamiges, eindeutiges Modell direkt unter Workspace. Dann berücksichtigt der Vergleich nur diesen Teil des Places. Die Ansicht nennt den gewählten Bereich. Verschobene oder umbenannte Objekte erscheinen als entfernt und hinzugefügt.

**Export JSON** enthält unter anderem Objektnamen, Pfade, Positionen und Asset-IDs. Prüfe den Bericht vor der Weitergabe. Der Quelltext von Skripten bleibt aus dem Bericht heraus. RigTrace führt keine Skripte aus und kann die Unbedenklichkeit eines Modells nicht bestätigen.

Die Karte zeigt Mittelpunkte und unterstützte Verbindungen. Ausrichtung, Form und einige Constraints fehlen. Die Grenzen liegen bei 32 MiB, 50.000 Instanzen und 128 Ebenen. [Technische Details und Tests](README.md)
