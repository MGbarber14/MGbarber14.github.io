# MGbarber — Turnos online

Sistema de turnos para barbería (1 barbero).  
Stack gratis: **GitHub Pages + Supabase + PWA**.

## Archivos

| Archivo | Uso |
|---------|-----|
| `index.html` | Clientes: servicios, reserva, mis turnos, chat |
| `admin.html` | Panel del barbero |
| `js/config.js` | URL y anon key de Supabase |
| `sql/setup.sql` | Tablas, políticas, servicios iniciales |

## Paso a paso — cuenta nueva de Supabase

### 1. Crear proyecto
1. Entrá a [https://supabase.com](https://supabase.com) con la cuenta nueva
2. **New project** → nombre `mgbarber` (o similar)
3. Elegí contraseña de base y región cercana
4. Esperá a que termine de crear

### 2. Desactivar confirmación de email (para probar fácil)
1. **Authentication** → **Providers** → **Email**
2. Desactivá **Confirm email**
3. Guardá

### 3. Crear tablas
1. **SQL Editor** → **New query**
2. Pegá **todo** el contenido de `sql/setup.sql`
3. **Run** → debe decir Success

### 4. Copiar claves
1. **Project Settings** (engranaje) → **API**
2. Si ves pestañas, preferí **Legacy anon, service_role**
3. Copiá:
   - **Project URL**
   - **anon public** key (`eyJ...`)

### 5. Pegar en el proyecto
Abrí `js/config.js` y reemplazá:

```js
const SUPABASE_URL = "https://XXXX.supabase.co";
const SUPABASE_ANON_KEY = "eyJ....";
```

Opcional: ajustá `STAFF_EMAILS` con los emails reales (informativo).

### 6. Probar en local
Con Live Server abrí la carpeta del proyecto:

- Cliente: `index.html`
- Panel: `admin.html`

### 7. Crear usuario barbero / admin
1. Desde **index.html** → **Crear cuenta** con el email del primo (nombre + teléfono)
2. En Supabase → **SQL Editor**:

```sql
-- Cambiá el email por el del barbero
update public.profiles
set role = 'barber'
where email = 'EMAIL_DEL_PRIMO@gmail.com';

-- Tu usuario admin
update public.profiles
set role = 'admin'
where email = 'TU_EMAIL@gmail.com';
```

3. Entrá a `admin.html` con ese email y contraseña

### 8. Realtime (chat y panel)
1. **Database** → **Replication** (o Publication)
2. Asegurate de que `appointments` y `messages` estén en la publication `supabase_realtime`  
   Si hace falta:

```sql
alter publication supabase_realtime add table public.appointments;
alter publication supabase_realtime add table public.messages;
```

### 9. Limpieza de chat (cada 2 semanas)
Correr a mano cuando quieras:

```sql
select public.cleanup_old_messages();
```

O programar un cron en Supabase (plan free tiene límites).

### 10. Publicar (cuando esté listo)
Subí la carpeta a GitHub → Pages (root o `/docs`).  
El link va al Instagram del barbero.  
En el celu: Chrome → “Instalar app” (PWA).

## Horarios (bloques de 1 hora)

- Lun–Vie: 14–15, 15–16, 16–17 y 20–21, 21–22  
- Sáb: 15–16 … 20–21  
- Dom: cerrado  

Editable en `js/config.js` → `WEEKLY_HOURS`.

## Estados de turno

pendiente → confirmado / rechazado  
confirmado → finalizado_pagado / no_se_presento / no_pago  
cliente puede cancelar pendiente o confirmado  

## WhatsApp

Número del flyer: **3364540945** → `5493364540945` en config.

## Notas

- Logo provisional: `assets/logo.svg` (reemplazar cuando tengan el definitivo)
- Precios iniciales según flyer (corte $7000, domicilios Emilia/San Nicolás)
- Promo “amigo gratis” por ahora se coordina en el chat / nota del turno
