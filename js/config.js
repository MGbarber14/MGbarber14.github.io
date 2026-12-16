// =============================================
// MGbarber - Configuración
// =============================================

const SUPABASE_URL = "https://pyqncqzisvfweqahpkef.supabase.co";
const SUPABASE_ANON_KEY =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InB5cW5jcXppc3Zmd2VxYWhwa2VmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTcyMTI0NTAsImV4cCI6MjExMjc4ODQ1MH0.ByPNHx7gckRigewdCA4LgqIJqg3EdmXwqiNhJ3ZHR24";

const WHATSAPP_NUMBER = "5493364540945";

const STAFF_EMAILS = ["barbermaxi791@gmail.com"];

const BUSINESS_NAME = "MGbarber";
const BUSINESS_TAGLINE = "Turnos online · San Nicolás y La Emilia";

// Bloques de 1 hora [startHour, endHour)
// Lun-Vie: 14-17 y 20-22 | Sáb: 15-21
const WEEKLY_HOURS = {
  0: [],
  1: [
    [14, 17],
    [20, 22],
  ],
  2: [
    [14, 17],
    [20, 22],
  ],
  3: [
    [14, 17],
    [20, 22],
  ],
  4: [
    [14, 17],
    [20, 22],
  ],
  5: [
    [14, 17],
    [20, 22],
  ],
  6: [[15, 21]],
};

const BOOKING_DAYS_AHEAD = 21;
const TIMEZONE = "America/Argentina/Buenos_Aires";


// Dirección del local (casa del barbero) — editable también desde panel Sitio web si está configurado
const BARBER_ADDRESS = "San Nicolás — completar dirección exacta";
const BARBER_MAPS_URL = "https://maps.google.com/?q=San+Nicolás+Buenos+Aires";
