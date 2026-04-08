const express = require("express");
const cors = require("cors");
const pool = require("./db");

const app = express();

console.log("DB URL USED:", process.env.DATABASE_URL);

const addDays = (date, days) => {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
};

const addMonths = (date, months) => {
  const d = new Date(date);
  d.setMonth(d.getMonth() + months);
  return d;
};

const toSQLDate = (date) => {
  return date.toISOString().split("T")[0]; 
};

// const STAGE_ORDER = [
//   'enquire',
//   'evaluation',
//   'rehabilitation',
//   'demo',
//   'trialFit',
//   'fitment',
//   'oneMonthFollowUp',
//   'threeMonthFollowUp',
// ];

// function getCurrentStage(processStages) {
//   let currentStage = 1;

//   STAGE_ORDER.forEach((stageKey, index) => {
//     if (processStages?.[stageKey]?.completed) {
//       currentStage = index + 1;
//     }
//   });

//   return currentStage;
// }

app.use(cors({
  origin: "*",
  methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  exposedHeaders: ["Content-Type", "Authorization"],
  // credentials: true
}));
app.use(express.json());

pool.query("SELECT 1")
  .then(() => console.log("PostgreSQL connected successfully"))
  .catch(err => console.error("PostgreSQL connection error", err));

app.get("/debug-db", async (req, res) => {
  const result = await pool.query("SELECT current_database(), current_schema()");
  res.json(result.rows[0]);
});

app.get("/debug-tables", async (req, res) => {
  const result = await pool.query(`
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
  `);
  res.json(result.rows);
});

app.get("/", (req, res) => {
  res.send("Backend is running");
});

app.get("/test-route", (req, res) => {
  res.send("Test route working");
});

// PROJECTS
app.get("/projects", async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT pr_id, pr_name FROM public.projects ORDER BY pr_id`
    );
    res.json(result.rows);
  } catch(err) {
    console.error(err);
    res.status(500).json({error: "Failed to fetch projects"});
  }
});

// CLINICIANS
app.get("/clinicians", async (req, res) => {
  try {
    const result = await pool.query("SELECT * FROM public.clinician");
    res.json(result.rows);
  } catch (err) {
    console.error("DB ERROR:", err.message);
    res.status(500).json({error: err.message});
  }
});

app.post("/clinicians", async (req, res) => {
  const {
    cl_name,
    cl_email,
    date_visited,
    date_sent,
    service_provided,
  } = req.body;
  try {
    const result = await pool.query(
      `INSERT INTO clinician (cl_name, cl_email, date_visited, date_sent, service_provided)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING *`,
      [cl_name, cl_email, date_visited, date_sent, service_provided]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error("DB ERROR:", err.message);
    res.status(500).json({error: err.message});
  }
});

// CLINICIANS_PATIENTS
app.get("/clinicians-with-patients", async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT
        c.cl_id,
        c.cl_name,
        c.cl_email,
        c.date_visited,
        c.service_provided,
        p.p_id
      FROM public.clinician c
      JOIN public.patients p
        ON p.cl_id = c.cl_id
    `);
    res.json(result.rows);
    } catch (err) {
      console.error("DB ERROR:", err.message);
      res.status(500).json({ error: err.message });
    }
});

// CLINICIANS FULL
app.get("/clinicians-full", async (req,res) => {
  const { projectId } = req.query;
  try {
    console.log(
      "CLINICIANS-FULL HIT",
      "projectId =", projectId,
      "params =", projectId ? [Number(projectId)] : [null]
    );
    const result = await pool.query(`
      SELECT DISTINCT ON (p.p_id)
        p.p_id,
        p.p_name,
        p.age,
        p.project_id,
        p.money_spent,
        pr.pr_name AS project_name,

        c.cl_id,
        c.cl_name,
        c.cl_email,

        cs.service_provided,
        cs.date_visited,
        cs.date_sent,

        g.g_id,
        g.status AS g_status,
        g.issue_date,
        
        ccy.charge_cycle
        
      FROM public.patients p
      LEFT JOIN public.grippy g
        ON p.g_id = g.g_id
      LEFT JOIN public.clinician c
        ON p.cl_id = c.cl_id
      LEFT JOIN public.clinician_service cs
        ON cs.p_id = p.p_id
      JOIN public.projects pr
        ON p.project_id = pr.pr_id
    
    LEFT JOIN (
      SELECT p_id,
             MAX(cycles) AS charge_cycle
             
      FROM public.grippy_cycle_logs
      GROUP BY p_id
    ) ccy ON ccy.p_id = p.p_id
      WHERE ($1::int IS NULL OR p.project_id = $1)
      ORDER BY p.p_id, cs.date_visited DESC NULLS LAST;`,
    projectId ? [Number(projectId)] : [null]
  );
    res.json(result.rows);
  } catch(err) {
    console.error("CLINICIANS-FULL ERROR >",err.message);
    res.status(500).json({error: err.message});
  }
  console.log("CLINICIANS FULL projectId =", projectId, typeof projectId);
});

// PATIENTS PROCESS STAGES
const mapStageKey = (name) => {
  switch (name.toLowerCase()) {
    case "enquire":
      return "enquire";
    case "evaluation":
      return "evaluation";
    case "rehabilitation":
      return "rehabilitation";
    case "demo":
      return "demo";
    case "trial fit":
      return "trialFit";
    case "fitment":
      return "fitment";
    case "one-month follow-up":
      return "oneMonthFollowUp";
    case "three-month follow-up":
      return "threeMonthFollowUp";
    default:
      return name.toLowerCase().replace(/\s+/g, "");
  }
};

app.get("/patients", async (req, res) => {
  const { projectId } = req.query;

  try {
    let query = `
      SELECT
        p.p_id,
        p.p_name,
        p.money_spent::int AS money_spent,
        COALESCE(p.s_id, 0) AS s_id,
        pr.pr_name AS project
      FROM public.patients p
      LEFT JOIN public.projects pr
        ON p.project_id = pr.pr_id
    `;
    const params = [];

    if (projectId && !isNaN(Number(projectId))) {
      query += " WHERE project_id = $1";
      params.push(Number(projectId));
    }

    // For production always live
    //const { rows } = await pool.query(query, params);
    let rows;
    try {
      const result = await pool.query(query, params);
      rows = result.rows;
    } catch (err) {
      console.log("Retrying DB query after error:");
      await new Promise(res => setTimeout(res, 2000)); 
      const result = await pool.query(query, params);
      rows = result.rows;
    }

    // const patientsResult = await pool.query(query, params);

    // const patients = patientsResult.rows.map(p => ({
    //   id: p.p_id,
    //   name: p.p_name,
    //   moneySpent: p.money_spent,
    //   stage: p.s_id,
    // }));

    // res.json(rows);
    const patients = rows.map(p => ({
      id: p.p_id,
      name: p.p_name,
      moneySpent: p.money_spent,
      stage: p.s_id,
      project: p.project,
    }));
    res.json(patients);
  } catch (err) {
    console.error("DB ERROR in /patients:", err);
    res.status(500).json({ error: "Failed to fetch patients" });
  }
});

app.get("/patients/:id/stages", async (req,res) => {
  const id = req.params?.id;
  if(!id) {
    return res.status(400).json({error: "Patient ID is required"});
  }
  try {
    const result = await pool.query(`
      SELECT
      s.s_id,
      s.s_name,
      ps.start_date,
      ps.completed_date,
      p.s_id AS current_stage_id,
      CASE
        WHEN s.s_id < p.s_id THEN 'completed'
        WHEN s.s_id = p.s_id THEN 'ongoing'
        ELSE 'due'
      END AS status
      FROM public.stage s
      LEFT JOIN public.patient_stage ps
        ON ps.s_id = s.s_id AND ps.p_id = $1
      JOIN public.patients p
        ON p.p_id = $1
      ORDER BY s.s_id;`, 
    [id]);
    const processStages = {};
    result.rows.forEach((row) => {
      const key = mapStageKey(row.s_name);
      processStages[key] = {
        completed: row.status === "completed",
        date: row.completed_date || row.start_date || null,
        status: row.status,
      };
    });
    res.json(processStages);
  } catch(err) {
    console.error("DB ERROR:", err.message);
    res.status(500).json({error: err.message});
  }
});

app.post("/patients", async (req, res) => {
  const { name, moneySpent, stage, projectId } = req.body;
  if (!name || !stage || !moneySpent) {
    return res.status(400).json({ error: "Missing required fields" });
  }
  try {
    const result = await pool.query(
      `INSERT INTO public.patients
        (p_name, money_spent, s_id, project_id)
      VALUES ($1, $2, $3, $4)
      RETURNING p_id
      `,
      [
        name, 
        Number(moneySpent), 
        Number(stage), 
        projectId ?? null,
      ]
    );
    res.status(201).json({
      message: "Patient added successfully",
      id: result.rows[0].p_id,
    });
  } catch (err) {
    console.error("DB ERROR:", err.message);
    res.status(500).json({ error: err.message });
  }
})

app.get("/patients/:id/init-stages", async (req, res) => {
  const { id } = req.params;

  try {
    const { rows } = await pool.query(
      `SELECT issue_date FROM public.grippy g JOIN public.patients p ON p.g_id = g.g_id WHERE p.p_id = $1`,
    [id]);
    const baseDate = rows[0]?.issue_date ? new Date(rows[0].issue_date) : new Date();
    const evaluationDate = baseDate;
    const rehabilitationDate = addDays(evaluationDate, 2);
    const demoDate = addDays(rehabilitationDate, 2);
    const trialFitDate = addDays(demoDate, 2);
    const fitmentDate = addDays(trialFitDate, 2);
    const oneMonthFollowUpDate = addMonths(fitmentDate, 1);
    const threeMonthFollowUpDate = addMonths(oneMonthFollowUpDate, 3);

    const evaluationSQLDate = toSQLDate(evaluationDate);
    const rehabilitationSQLDate = toSQLDate(rehabilitationDate);
    const demoSQLDate = toSQLDate(demoDate);
    const trialFitSQLDate = toSQLDate(trialFitDate);
    const fitmentSQLDate = toSQLDate(fitmentDate);
    const oneMonthFollowUpSQLDate = toSQLDate(oneMonthFollowUpDate);
    const threeMonthFollowUpSQLDate = toSQLDate(threeMonthFollowUpDate);

    const existing = await pool.query(
      "SELECT COUNT(*) FROM public.patient_stage WHERE p_id = $1",
      [id]
    );

    if (Number(existing.rows[0].count) > 0) {
      return res.status(400).json({
        message: "Stages already exist for this patient"
      });
    }

    await pool.query(
  `
  INSERT INTO patient_stage (p_id, s_id, status, start_date, completed_date)
  SELECT
    $1,
    s.s_id,
    'due',
    CASE
      WHEN LOWER(s.s_name) = 'enquire' THEN $2::date
      WHEN LOWER(s.s_name) = 'evaluation' THEN $2::date
      WHEN LOWER(s.s_name) = 'rehabilitation' THEN $3::date
      WHEN LOWER(s.s_name) = 'demo' THEN $4::date
      WHEN LOWER(s.s_name) = 'trial fit' THEN $5::date
      WHEN LOWER(s.s_name) = 'fitment' THEN $6::date
      WHEN LOWER(s.s_name) = 'one-month follow-up' THEN $7::date
      WHEN LOWER(s.s_name) = 'three-month follow-up' THEN $8::date
      ELSE NULL
    END,
    NULL
  FROM public.stage s
  `,
  [
    id,
    evaluationSQLDate,
    rehabilitationSQLDate,
    demoSQLDate,
    trialFitSQLDate,
    fitmentSQLDate,
    oneMonthFollowUpSQLDate,
    threeMonthFollowUpSQLDate
  ]
);

    res.json({
      message: "Patient stages initialized successfully",
      patient_id: id
    });

  } catch (err) {
    console.error("INIT STAGES ERROR:", err.message);
    res.status(500).json({ error: err.message });
  }
});

app.post("/patients/:id/stages/:stageId/start", async (req, res) => {
  const { id, stageId } = req.params;

  try {
    await pool.query(
      `
      UPDATE patient_stage
      SET status = 'ongoing'
      WHERE p_id = $1 AND s_id = $2
      `,
      [id, stageId]
    );

    res.json({ message: "Stage marked as ongoing" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to start stage" });
  }
});

app.post("/patients/:id/stages/:stageId/complete", async (req, res) => {
  const { id, stageId } = req.params;

  try {
    await pool.query(
      `
      UPDATE patient_stage
      SET status = 'completed',
          completed_date = CURRENT_DATE
      WHERE p_id = $1 AND s_id = $2
      `,
      [id, stageId]
    );

    res.json({ message: "Stage completed" });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to complete stage" });
  }
});

// USAGE HOURS GRAPH (PER PATIENT)
app.get("/patients/:id/usage-graph", async (req, res) => {
  const { id } = req.params;
  try {
    const result = await pool.query(`
      SELECT 
      log_date AS date,
      usage_hours AS hours
      FROM public.grippy_usage_logs
      WHERE p_id = $1
      ORDER BY log_date `,
    [id]);
    res.json(result.rows);
  } catch(err) {
    console.error("DB ERROR:", err.message);
    res.status(500).json({error: err.message});
  }
});

// TEMPERATURE GRAPH (PER PATIENT)
app.get("/patients/:id/temperature-graph", async (req, res) => {
  const { id } = req.params;
  try {
    const result = await pool.query(`
      SELECT 
      log_time AS time,
      device_temp AS temp,
      ambient_temp AS ambient
      FROM public.grippy_temp_logs
      WHERE p_id = $1
      ORDER BY log_time`,
    [id]);
    res.json(result.rows);
  } catch(err) {
    console.error("DB ERROR:", err.message);
    res.status(500).json({error: err.message});
  }
});

// CYCLES GRAPH (PER PATIENT)
app.get("/patients/:id/cycles-graph", async (req,res) => {
  const { id } = req.params;
  try {
    const result = await pool.query(`
      SELECT
      log_time AS time,
      cycles
      FROM public.grippy_cycle_logs
      WHERE p_id = $1
      ORDER BY log_time`,
    [id]);
    res.json(result.rows);
  } catch(err) {
    console.error("DB ERROR:", err.message);
    res.status(500).json({error: err.message});
  }
});

// MOTOR LOCK GRAPH (PER PATIENT)
app.get("/patients/:id/motor-lock-graph", async (req, res) => {
  const { id } = req.params;

  try {
    const result = await pool.query(`
      SELECT
        log_time AS time,
        locks
      FROM public.grippy_motor_lock_logs
      WHERE p_id = $1
      ORDER BY log_time
    `, [id]);

    res.json(result.rows);
  } catch (err) {
    console.error("DB ERROR:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// FALLS GRAPH (PER PATIENT)
app.get("/patients/:id/falls-graph", async (req, res) => {
  const { id } = req.params;

  try {
    const result = await pool.query(`
      SELECT
        log_time AS time,
        falls
      FROM public.grippy_fall_logs
      WHERE p_id = $1
      ORDER BY log_time
    `, [id]);

    res.json(result.rows);
  } catch (err) {
    console.error("DB ERROR:", err.message);
    res.status(500).json({ error: err.message });
  }
});

//PIE CHART USING USAGE HOURS
app.get("/patients/:id/usage-distribution", async (req, res) => {
  try {
    const { id } = req.params;
    const { range } = req.query;

    let days;
    switch (range) {
      case "week":
        days = 7;
        break;
      case "month":
        days = 30;
        break;
      case "six_months":
        days = 180;
        break;
      default:
        return res.status(400).json({ error: "Invalid range" });
    }

    const result = await pool.query(`
      SELECT 
      COALESCE(SUM(usage_hours), 0) AS on_hours
      FROM public.grippy_usage_logs
      WHERE p_id = $1
      AND log_date >= CURRENT_DATE - INTERVAL '${days} days'`,
    [id]);
    const onHours = Number(result.rows[0].on_hours);
    const totalHours = days * 24;
    const offHours = totalHours - onHours;

    res.json({
      onHours,
      offHours,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Server error" });
  }
});

//SERVICE CALL DATES
app.get("/patients/:id/service-info", async(req,res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(`
      SELECT
        p.next_service_call,
        MAX(cs.date_visited) AS last_service_date,
        CURRENT_DATE - MAX(cs.date_visited) AS days_without_issues
      FROM public.patients p
      LEFT JOIN public.clinician_service cs
        ON cs.p_id = p.p_id
      WHERE p.p_id = $1
      GROUP BY p.next_service_call;`,
    [id]);
    if (result.rows.length === 0) {
      return res.json({
        lastServiceCall: null,
        nextServiceCall: null,
        daysWithoutIssues: null,
      });
    }
    const row = result.rows[0];
    res.json({
      lastServiceCall: row.last_service_date,
      nextServiceCall: row.next_service_call,
      daysWithoutIssues: row.days_without_issues,
    });
  } catch(err) {
    console.error(err);
    res.status(500).json({error: "Server error"});
  }
});

app.post("/patients/:id/service", async (req, res) => {
  const { id } = req.params;
  const { cl_id, service_provided, date_visited, date_sent } = req.body;

  await pool.query(`
    INSERT INTO clinician_service
      (cl_id, p_id, service_provided, date_visited, date_sent)
    VALUES ($1, $2, $3, $4, $5)`,
    [cl_id, id, service_provided, date_visited, date_sent]
  );

  res.json({ message: "Service recorded" });
});

app.delete("/patients/:id", async (req, res) => {
  const { id } = req.params;
  await pool.query("DELETE FROM public.patients WHERE p_id = $1", [id]);
  res.sendStatus(204);
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});


//   ${projectId ? "WHERE project_id = $1" : ""}`,
    // projectId ? [projectId] : []