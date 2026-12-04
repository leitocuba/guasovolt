# GuasoVolt

Tienda tecnológica y servicio técnico en Guantánamo, Cuba.

## Estado del proyecto

Fase inicial: estructura técnica y primera interfaz pública. El catálogo real, los pedidos, los pagos, el inventario y el panel administrativo todavía no están habilitados.

## Decisiones de producto confirmadas

- Marca: GuasoVolt.
- Descriptor: Energía · Electrónica · Servicio técnico.
- Prioridad comercial: EcoFlow y otras estaciones de energía.
- Monedas: CUP, USD y USDT, con selección de una sola moneda por pedido.
- Pagos: CUP/USD presenciales; USDT mediante transferencia TRC20.
- Reservas: 24 horas desde la aceptación del administrador.
- Servicio técnico: principalmente EcoFlow y otras estaciones de energía.
- Horario: todos los días, 8:30–12:00 y 14:00–18:00.
- Ubicación: 4 Este, #665, entre Narciso López y Paseo, Guantánamo, Cuba.

## Arquitectura prevista

- Cloudflare Workers: aplicación web y API.
- Cloudflare D1: datos comerciales.
- Cloudflare R2: fotografías y documentos.
- Cron Triggers: expiración de reservas.
- HTML, CSS y JavaScript nativos, sin framework.

## Desarrollo local

Instalar Wrangler como dependencia de desarrollo y ejecutar:

```bash
npx wrangler dev
```

Antes de desplegar, configurar los recursos de Cloudflare y sus identificadores en `wrangler.jsonc`. Nunca guardar secretos en el repositorio.

## Seguridad

Los precios, disponibilidad, reservas y pagos deberán validarse en el servidor. Los documentos de reparación y los datos privados de clientes no deben exponerse como archivos públicos.
