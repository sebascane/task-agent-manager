# Task Agent Manager

Aplicación web para organizar tareas de agentes de IA y controlar cuánto gastan. Está en español y se
instala en tu propia computadora o servidor, para una sola persona.

![Un agente trabajando: lo gastado, su tope y el aviso del 80 %](docs/mi-dia.png)

## Estado

El proyecto se construye por etapas. Hoy funcionan las dos primeras:

- Proyectos con presupuesto mensual y un máximo por mes entre todos.
- Carga de varias tareas a la vez, con modelo de Claude sugerido y costo estimado.
- Un agente que hace una tarea en la nube de Anthropic, con el gasto en dinero y en tokens a la vista.
- Aviso al 80 % del tope y detención al llegar. Podés darle más, pausarlo o terminar ahí.
- Resultado y archivos para revisar y aprobar.
- Moneda principal y equivalente en otra, con cotización automática o manual.
- Ingreso con GitHub para un solo usuario.

Por ahora trabaja un agente a la vez y no se conecta a tus repositorios.

**Empezar una tarea gasta dinero real de tu cuenta de Anthropic.** Sin una clave cargada, no gasta nada.

## Cómo cuida el gasto

- Al empezar, el tope de la tarea se aparta del presupuesto del proyecto. Si no entra, no empieza.
- El tope lo hace cumplir Anthropic, no esta aplicación: rige aunque la cierres.
- El último paso del agente puede pasarse apenas del tope.
- Los topes se fijan en dólares. Tu moneda es un equivalente.
- Conviene poner además un límite de gasto en tu cuenta de Anthropic.

## Probarla en tu computadora

Necesitás [Node.js](https://nodejs.org) 22 o más nuevo y [Git](https://git-scm.com).

```bash
git clone https://github.com/sebascane/task-agent-manager.git
cd task-agent-manager
npm install
npm run setup
npm run dev
```

Abrí <http://localhost:3000> y elegí **Entrar en modo local**. Los datos quedan en la carpeta `.data`.
No hace falta instalar una base de datos.

`npm run setup` crea el archivo `.env.local` con una llave de cifrado propia. No lo compartas ni lo subas a
GitHub. Si lo perdés, vas a tener que volver a cargar tu clave de Anthropic.

### En Windows, dentro de WSL

Con Ubuntu en WSL no hace falta instalar nada en Windows. Todo esto va en la terminal de Ubuntu:

```bash
sudo apt update && sudo apt install -y curl git
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.42.0/install.sh | bash
source ~/.bashrc
nvm install 22

cd ~
git clone https://github.com/sebascane/task-agent-manager.git
cd task-agent-manager
npm install
npm run setup
npm run dev
```

Después abrí <http://localhost:3000> en el navegador de Windows. Conviene clonar en la carpeta de Ubuntu (`~`) y
no en `/mnt/c`, que es bastante más lenta. Para cerrar la aplicación, apretá `Ctrl` + `C` en la terminal. Para
volver a abrirla, entrá a la carpeta y ejecutá `npm run dev`.

Para desinstalarla, borrá la carpeta `task-agent-manager`. Ahí están el código y tus datos.

## Entrar con GitHub

El modo local solo funciona con `npm run dev` y desde la misma computadora. Para publicar la aplicación hace
falta una GitHub App:

1. En GitHub, abrí [Settings → Developer settings → GitHub Apps → New GitHub App](https://github.com/settings/apps/new).
2. En **Callback URL** poné la dirección de tu aplicación seguida de `/api/auth/callback`. Por ejemplo,
   `http://localhost:3000/api/auth/callback`.
3. Desactivá **Webhook → Active**. No hace falta ningún permiso.
4. Creá la aplicación y generá un **client secret**.
5. Completá `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` y `ALLOWED_GITHUB_LOGIN` (tu usuario) en `.env.local`.

La aplicación solo le pregunta a GitHub quién sos. No guarda el acceso que recibe.

## Configuración

Todas las opciones están explicadas en [`.env.example`](.env.example). Para publicarla:

- Usá PostgreSQL con `DATABASE_URL`. Las tablas se crean solas al arrancar.
- Poné en `APP_URL` la dirección pública, con `https://`.
- Ejecutá `npm run build` y después `npm start`.

## Seguridad

- La clave de Anthropic se cifra con AES-256-GCM. La llave está en `APP_ENCRYPTION_KEY`, fuera de la base.
- Después de guardarla, la pantalla solo recibe los últimos 4 caracteres.
- El agente trabaja en un contenedor aislado de Anthropic, sin tus claves, cuentas ni repositorios, y sin navegar por internet.
  Solo puede descargar paquetes de programación.
- Lo que le escribís y lo que produce queda guardado en tu cuenta de Anthropic.
- El permiso para entrar se comprueba en cada pedido.

## Desarrollo

```bash
npm run lint
npm run typecheck
npm test
npm run build && npm run test:e2e
```

La primera vez, instalá el navegador de las pruebas con `npx playwright install chromium`.
Las pruebas usan un Anthropic simulado (`e2e/anthropic-falso.mjs`): no gastan ni necesitan una clave.
Si cambiás `src/db/schema.ts`, generá la migración con `npm run db:generate`.

Las cotizaciones automáticas vienen de [Exchange Rate API](https://www.exchangerate-api.com).

## Licencia

[MIT](LICENSE)
