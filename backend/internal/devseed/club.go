package devseed

import (
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/access"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/channels"
	"github.com/albrecfa05/ehrenamt-app-0/backend/internal/members"
)

const clubName = "Sportverein Beispieldorf"

var demoAreas = []struct {
	name     string
	inactive bool
}{
	{name: "Vorstand"}, {name: "Tischtennis"}, {name: "Fußball"}, {name: "Turnen"}, {name: "Jugend"}, {name: "Festausschuss"},
	{name: "Kegeln", inactive: true},
}

var adminDepartments = []access.Department{access.DepartmentBoard}

// A department the club made itself. It goes to the last of the demoContributors.
const ownDepartment = "Kassenprüfung"

var demoContributors = []struct {
	username    string
	departments []access.Department
	areas       []string
}{
	{zuarbeit, []access.Department{access.DepartmentYouth, access.DepartmentMembership}, []string{"Jugend", "Turnen"}},
	{bezirk, []access.Department{access.DepartmentSports, access.DepartmentEvents}, []string{"Tischtennis", "Fußball", "Festausschuss"}},
}

// Offices without a holder show what a vacancy looks like.
var demoOffices = []struct{ area, name, holder, deputy string }{
	{"Vorstand", "Vorsitz", admin, ""},
	{"Vorstand", "Kasse", admin, ""},
	{"Vorstand", "Schriftführung", "", ""},
	{"Tischtennis", "Abteilungsleitung", bezirk, admin},
	{"Tischtennis", "Gerätewart", "", ""},
	{"Fußball", "Abteilungsleitung", "", bezirk},
	{"Turnen", "Übungsleitung", zuarbeit, ""},
	{"Jugend", "Jugendleitung", zuarbeit, admin},
	{"Festausschuss", "Leitung", bezirk, admin},
}

var demoChannels = []channels.Channel{
	{Key: channels.Email},
	{Key: channels.WhatsApp, Note: "Gruppe „Verein aktuell“, für die Jugend die Elterngruppe"},
	{Key: channels.NoticeBoard, Note: "Schaukasten an der Turnhalle"},
}

func groups(list ...members.TargetGroup) []members.TargetGroup { return list }

// All people are made up. Brothers and sisters share the contact of a parent, some people have only one kind of
// contact or none, and some belong to two groups.
var demoMembers = []members.Input{
	{FirstName: "Lena", LastName: "Ahorn", GuardianName: "Petra Ahorn", Email: "petra.ahorn@example.org", Phone: "0000 100001", TargetGroups: groups(members.ActiveYouth)},
	{FirstName: "Tim", LastName: "Ahorn", GuardianName: "Petra Ahorn", Email: "petra.ahorn@example.org", Phone: "0000 100001", TargetGroups: groups(members.ActiveYouth)},
	{FirstName: "Mia", LastName: "Birke", GuardianName: "Jens Birke", Email: "jens.birke@example.org", TargetGroups: groups(members.ActiveYouth)},
	{FirstName: "Jonas", LastName: "Jung", GuardianName: "Julia Jung", Email: "julia.jung@example.org", Phone: "0000 100002", TargetGroups: groups(members.ActiveYouth)},
	{FirstName: "Finn", LastName: "Linde", GuardianName: "Sabine Linde", Phone: "0000 100003", TargetGroups: groups(members.ActiveYouth)},
	{FirstName: "Emma", LastName: "Kiefer", GuardianName: "Olaf Kiefer", Email: "olaf.kiefer@example.org", TargetGroups: groups(members.ActiveYouth, members.HobbyPlayer)},
	{FirstName: "Noah", LastName: "Tanne", GuardianName: "Miriam Tanne", Email: "miriam.tanne@example.org", Phone: "0000 100004", TargetGroups: groups(members.ActiveYouth)},
	{FirstName: "Clara", LastName: "Weide", GuardianName: "Holger Weide", Email: "holger.weide@example.org", TargetGroups: groups(members.ActiveYouth)},

	{FirstName: "Emil", LastName: "Erwachsen", Email: "emil.erwachsen@example.org", Phone: "0000 200001", TargetGroups: groups(members.ActiveAdult)},
	{FirstName: "Katrin", LastName: "Bergmann", Email: "katrin.bergmann@example.org", TargetGroups: groups(members.ActiveAdult)},
	{FirstName: "Mehmet", LastName: "Demo", Email: "mehmet.demo@example.org", Phone: "0000 200002", TargetGroups: groups(members.ActiveAdult)},
	{FirstName: "Sofia", LastName: "Fiktiv", Email: "sofia.fiktiv@example.org", TargetGroups: groups(members.ActiveAdult)},
	{FirstName: "Lukas", LastName: "Grund", Phone: "0000 200003", TargetGroups: groups(members.ActiveAdult)},
	{FirstName: "Nadine", LastName: "Hartmann", Email: "nadine.hartmann@example.org", TargetGroups: groups(members.ActiveAdult)},
	{FirstName: "Piotr", LastName: "Muster", Email: "piotr.muster@example.org", TargetGroups: groups(members.ActiveAdult, members.HobbyPlayer)},
	{FirstName: "Vera", LastName: "Vorlage", Email: "vera.vorlage@example.org", Phone: "0000 200004", TargetGroups: groups(members.ActiveAdult)},

	{FirstName: "Hanna", LastName: "Hobby", Email: "hanna.hobby@example.org", TargetGroups: groups(members.HobbyPlayer)},
	{FirstName: "Dieter", LastName: "Eiche", Email: "dieter.eiche@example.org", Phone: "0000 300001", TargetGroups: groups(members.HobbyPlayer)},
	{FirstName: "Greta", LastName: "Feld", Email: "greta.feld@example.org", TargetGroups: groups(members.HobbyPlayer)},
	{FirstName: "Ibrahim", LastName: "Garten", Phone: "0000 300002", TargetGroups: groups(members.HobbyPlayer)},
	{FirstName: "Rita", LastName: "Quelle", Email: "rita.quelle@example.org", TargetGroups: groups(members.HobbyPlayer, members.Passive)},
	{FirstName: "Stefan", LastName: "Sommer", Email: "stefan.sommer@example.org", TargetGroups: groups(members.HobbyPlayer)},

	{FirstName: "Paula", LastName: "Passiv", Email: "paula.passiv@example.org", TargetGroups: groups(members.Passive)},
	{FirstName: "Bernd", LastName: "Ackermann", Email: "bernd.ackermann@example.org", Phone: "0000 400001", TargetGroups: groups(members.Passive)},
	{FirstName: "Christa", LastName: "Dorf", Phone: "0000 400002", TargetGroups: groups(members.Passive)},
	{FirstName: "Heinz", LastName: "Isar", TargetGroups: groups(members.Passive)},
	{FirstName: "Monika", LastName: "Nordheim", Email: "monika.nordheim@example.org", TargetGroups: groups(members.Passive)},
	{FirstName: "Ulrich", LastName: "Winter", Email: "ulrich.winter@example.org", Phone: "0000 400003", TargetGroups: groups(members.Passive)},
	{FirstName: "Yvonne", LastName: "Zeller", Email: "yvonne.zeller@example.org", TargetGroups: groups(members.Passive)},
}

var formerMember = members.Input{FirstName: "Oskar", LastName: "Ehemalig", Email: "oskar.ehemalig@example.org", TargetGroups: groups(members.ActiveAdult)}
