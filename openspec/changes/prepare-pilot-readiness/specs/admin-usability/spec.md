## ADDED Requirements

### Requirement: Focused administrator dashboard

The administrator dashboard SHALL show the quick actions, the figure cards and a "Needs attention" list first. The list covers expired or soon-expiring documents, buses out of service, students without a seat and open parent concerns, each linked to the page that resolves it. Charts, the map, weather, traffic and system services SHALL be in collapsible sections, closed by default, whose state is remembered per user. Their data SHALL not be requested until a section is opened.

#### Scenario: Closed sections

- **WHEN** a Transport Admin opens the dashboard for the first time
- **THEN** the weather, traffic and system services sections are closed and their APIs are not called

### Requirement: Simpler seat allocation filters

Seat allocation SHALL show Direction and Search. The other filters (seat, route, bus, location, class, section) SHALL be under "More filters", which shows how many are active and offers "Clear filters".

#### Scenario: Active filter count

- **WHEN** an administrator sets the class and route filters and closes "More filters"
- **THEN** the button reads "More filters (2 active)" and the list stays filtered

### Requirement: Plain-language optimisation text

The AI Optimisation page SHALL describe the feature without technical product names, for example: "Suggests better routes for the buses you choose, using real road distances. Nothing changes until you approve a suggestion." Technical details SHALL be in a closed "How this works" section.

#### Scenario: Default text

- **WHEN** a Transport Admin opens AI Optimisation
- **THEN** the visible introduction contains neither "OR-Tools" nor "OSRM"

### Requirement: Manageable notifications

The notifications page SHALL filter by kind and group entries by day. It SHALL offer "Mark these as read" for the current filter. The unread count on the bell SHALL remain the true number of unread notifications.

#### Scenario: Mark one kind read

- **WHEN** an administrator filters to "Delayed" and chooses "Mark these as read"
- **THEN** only delay notifications become read and the bell count falls by that number

### Requirement: Compact mobile navigation

Below the medium screen width, the top bar SHALL take one row: the city selector moves into the menu. Tab strips that overflow SHALL scroll sideways with a visible sign that more tabs follow. Keyboard and screen-reader access SHALL be kept, and the automated accessibility checks SHALL pass.

#### Scenario: Phone width

- **WHEN** a Transport Admin opens Routes & Stops at 390 pixels wide
- **THEN** the top bar is one row, and the "AI Optimisation" tab can be reached by scrolling the tab strip, which shows that more tabs follow
