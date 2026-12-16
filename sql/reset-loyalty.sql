-- Resetear TODAS las tarjetas de fidelidad (sellos)
update public.profiles
set
  loyalty_stamps = 0,
  loyalty_free_available = false,
  loyalty_unseen = 0;

-- Solo un email:
-- update public.profiles
-- set loyalty_stamps = 0, loyalty_free_available = false, loyalty_unseen = 0
-- where lower(email) = lower('barbermaxi791@gmail.com');
