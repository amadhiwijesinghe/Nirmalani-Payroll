import { useState, useEffect } from "react";
import axios from "axios";

import {
  Box,
  Paper,
  Typography,
  Grid,
  TextField,
  Button,
  Table,
  TableContainer,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  FormControl,
  InputLabel,
  Select,
  MenuItem
} from "@mui/material";

const API =
  process.env.REACT_APP_API_URL || "https://nirmalani-payroll-production.up.railway.app";

export default function TeaCollection({
  plantation
}) {

  const [workers, setWorkers] = useState([]);
  const [data, setData] = useState([]);

  const [workerId, setWorkerId] = useState("");
  const [selectedEpf, setSelectedEpf] = useState("");

  const [date, setDate] = useState("");
  const [kg, setKg] = useState("");
  const [editingId, setEditingId] = useState(null);
  const [editKg, setEditKg] = useState("");

  const [filterMonth, setFilterMonth] = useState("");
  const [weekStart, setWeekStart] = useState("");
  const [weekEnd, setWeekEnd] = useState("");
  const [dailyReportDate, setDailyReportDate] = useState("");
  const [distributionData, setDistributionData] = useState([]);
  const [distributionDate, setDistributionDate] = useState("");
  // Tea Distribution Filters
  const [distributionFilterMonth, setDistributionFilterMonth] = useState("");
  const [distributionWeekStart, setDistributionWeekStart] = useState("");
  const [distributionWeekEnd, setDistributionWeekEnd] = useState("");

  // Tea Distribution Editing
  const [editingDistributionId, setEditingDistributionId] = useState(null);
  const [editDistributionDate, setEditDistributionDate] = useState("");
  const [editDistributionCompany, setEditDistributionCompany] = useState("");
  const [editDistributionKg, setEditDistributionKg] = useState("");
  const [company, setCompany] = useState("");
  const [distributionKg, setDistributionKg] = useState("");

  useEffect(() => {

    fetchWorkers();
    fetchData();
    fetchDistribution();

  }, [plantation]);


// FETCH WORKERS
const fetchWorkers = async () => {
  try {
    const token = localStorage.getItem("token");

    const headers = {
      Authorization: `Bearer ${token}`
    };

    const plantationRes = await axios.get(
      `${API}/plantation-workers?plantation=${plantation}`,
      { headers }
    );

    let allWorkers = (plantationRes.data || []).map(worker => ({
      ...worker,
      worker_type: "plantation"
    }));

    // Include casual workers only for Ingurupaththala
    if (plantation === "ingurupaththala") {
      const casualRes = await axios.get(
        `${API}/casual-workers?plantation=${plantation}`,
        { headers }
      );

      const casualWorkers = (casualRes.data || []).map(worker => ({
        ...worker,
        worker_type: "casual"
      }));

      allWorkers = [...allWorkers, ...casualWorkers];
    }

    setWorkers(allWorkers);

  } catch (err) {
    console.error(
      "Fetch Tea Collection Workers Error:",
      err.response?.data || err
    );

    setWorkers([]);
  }
};


  // FETCH DATA
  const fetchData = async () => {

  try {

    const res = await axios.get(
      `${API}/tea-collection?plantation=${plantation}`,
      {
        headers: {
          Authorization: `Bearer ${localStorage.getItem("token")}`
        }
      }
    );

    console.log("Tea Collection Data:", res.data);

    setData(res.data || []);

  } catch (err) {

    console.error(
      "Tea Collection Load Error:",
      err.response?.data || err
    );

    setData([]);

  }

};

  //FETCH DISTRIBUTION
  const fetchDistribution = async () => {

    try {

      const res = await axios.get(
        `${API}/tea-distribution?plantation=${plantation}`,
        {
          headers: {
            Authorization: `Bearer ${localStorage.getItem("token")}`
          }
        }
      );

      setDistributionData(res.data);

    } catch (err) {

      console.error(err);

    }
  };

  // SAVE TEA COLLECTION
const saveTeaCollection = async () => {

  // NIRMALANI
  if (plantation === "nirmalani") {

    if (!date || !kg) {
      alert("Please enter Date and KG");
      return;
    }

    try {

      await axios.post(
        `${API}/tea-collection`,
        {
          date,
          kg,
          plantation
        }
      );

      alert("✅ Tea Collection Saved");

      setDate("");
      setKg("");

      fetchData();

    } catch (err) {

      console.error(
        "Nirmalani Tea Save Error:",
        err.response?.data || err
      );

      alert(
        err.response?.data?.message ||
        "Error saving tea collection"
      );
    }

    return;
  }


  // INGURUPATHTHALA
  if (!workerId || !date || !kg) {

    alert("Fill all fields");

    return;
  }

  const [workerType, actualWorkerId] = workerId.split("-");

  try {

    await axios.post(
      `${API}/tea-collection`,
      {
        worker_id: actualWorkerId,
        worker_type: workerType,
        date,
        kg,
        plantation
      }
    );

    alert("✅ Tea Collection Saved");

    setDate("");
    setKg("");

    fetchData();

  } catch (err) {

    console.error(err);

    alert(
      err.response?.data?.message ||
      "Error saving"
    );
  }
};

  const saveDistribution = async () => {

    if (
      !distributionDate ||
      !company ||
      !distributionKg
    ) {
      alert("Fill all fields");
      return;
    }

    try {

      await axios.post(
        `${API}/tea-distribution`,
        {
          distribution_date: distributionDate,
          company,
          kg: distributionKg,
          plantation
        },
        {
          headers: {
            Authorization: `Bearer ${localStorage.getItem("token")}`
          }
        }
      );

      alert("✅ Distribution Saved");

      setDistributionDate("");
      setCompany("");
      setDistributionKg("");

      fetchDistribution();

    } catch (err) {

      console.error(err);

      alert("Error saving distribution");
    }
  };

  // Edit Tea Distribution
const handleEditDistribution = (row) => {
  setEditingDistributionId(row.id);
  setEditDistributionDate(String(row.distribution_date).slice(0, 10));
  setEditDistributionCompany(row.company);
  setEditDistributionKg(row.kg);
};

// Delete Tea Distribution
const handleDeleteDistribution = async (id) => {
  if (!window.confirm("Are you sure you want to delete this distribution record?")) {
    return;
  }

  try {
    await axios.delete(`${API}/tea-distribution/${id}`, {
      headers: {
        Authorization: `Bearer ${localStorage.getItem("token")}`
      }
    });

    alert("Distribution record deleted successfully");
    fetchDistribution();

  } catch (err) {
    console.error(err);
    alert("Error deleting distribution record");
  }
};

// Update Tea Distribution
const updateDistribution = async () => {
  if (
    !editDistributionDate ||
    !editDistributionCompany ||
    !editDistributionKg ||
    Number(editDistributionKg) <= 0
  ) {
    alert("Please enter a valid date, company and KG");
    return;
  }

  try {
    await axios.put(
      `${API}/tea-distribution/${editingDistributionId}`,
      {
        distribution_date: editDistributionDate,
        company: editDistributionCompany,
        kg: editDistributionKg
      },
      {
        headers: {
          Authorization: `Bearer ${localStorage.getItem("token")}`
        }
      }
    );

    alert("Distribution record updated successfully");

    setEditingDistributionId(null);
    setEditDistributionDate("");
    setEditDistributionCompany("");
    setEditDistributionKg("");

    fetchDistribution();

  } catch (err) {
    console.error(err);
    alert("Error updating distribution record");
  }
};

  // DELETE
  const deleteCollection = async (id) => {

    if (!window.confirm("Delete entry?")) {
      return;
    }

    try {

      await axios.delete(
        `${API}/tea-collection/${id}`
      );

      alert("Deleted");

      fetchData();

    } catch (err) {

      console.error(err);
    }
  };

  // UPDATE KG
    const updateKg = async (id) => {

    if (!editKg) {
        alert("Enter KG");
        return;
    }

    try {

        await axios.put(
        `${API}/tea-collection/${id}`,
        {
            kg: editKg
        }
        );

        alert("✅ Updated");

        setEditingId(null);
        setEditKg("");

        fetchData();

    } catch (err) {

        console.error(err);

        alert("Update failed");
    }
    };

// TOTAL KG
  const totalKg = data
    .filter(
      row =>
        !filterMonth ||
        row.date.substring(0, 7) === filterMonth
    )
    .reduce(
      (acc, row) => acc + Number(row.kg),
      0
    );
// Tea Distribution Summary
const sawKg = distributionData
  .filter(row => row.company === "SAW")
  .reduce((sum, row) => sum + Number(row.kg || 0), 0);

const nildiyaKg = distributionData
  .filter(row => row.company === "Nildiya")
  .reduce((sum, row) => sum + Number(row.kg || 0), 0);

const fairylandKg = distributionData
  .filter(row => row.company === "Fairyland")
  .reduce((sum, row) => sum + Number(row.kg || 0), 0);

const totalDistributed =
  plantation === "nirmalani"
    ? fairylandKg
    : sawKg + nildiyaKg;

    // Filtered Tea Distribution Summary
const filteredDistributionData = distributionData.filter((row) => {
  const rowDate = String(row.distribution_date).slice(0, 10);

  if (distributionFilterMonth) {
    return rowDate.startsWith(distributionFilterMonth);
  }

  if (distributionWeekStart && distributionWeekEnd) {
    return (
      rowDate >= distributionWeekStart &&
      rowDate <= distributionWeekEnd
    );
  }

  return false;
});

const filteredSawKg = filteredDistributionData
  .filter(row => row.company === "SAW")
  .reduce((sum, row) => sum + Number(row.kg || 0), 0);

const filteredNildiyaKg = filteredDistributionData
  .filter(row => row.company === "Nildiya")
  .reduce((sum, row) => sum + Number(row.kg || 0), 0);

const filteredFairylandKg = filteredDistributionData
  .filter(row => row.company === "Fairyland")
  .reduce((sum, row) => sum + Number(row.kg || 0), 0);

const filteredTotalDistributed =
  plantation === "nirmalani"
    ? filteredFairylandKg
    : filteredSawKg + filteredNildiyaKg;

    const remainingStock =
      totalKg - totalDistributed;
        // PRINT MONTLY AND WEEKLY REPORTS
    const printMonthlyReport = () => {

    const rows = data.filter(
        row =>
        !filterMonth ||
        row.date.substring(0, 7) === filterMonth
    );

    let total = 0;

    const tableRows = rows.map(row => {

        total += Number(row.kg);

        return `
        <tr>
            <td>${row.name}</td>
            <td>${row.epf_no}</td>
            <td>${row.date.split("T")[0]}</td>
            <td>${row.kg}</td>
        </tr>
        `;
    }).join("");

    const monthlyDistribution =
      distributionData.filter(
        row =>
          !filterMonth ||
          row.distribution_date?.substring(0,7) === filterMonth
      );

    const distributionRows =
      monthlyDistribution.map(row => `
        <tr>
          <td>${row.distribution_date}</td>
          <td>${row.company}</td>
          <td>${row.kg}</td>
        </tr>
      `).join("");

    const html = `
        <html>

        <head>

            <title>
            Tea Collection Report
            </title>

            <style>

            body {
                font-family: Arial;
                padding: 20px;
            }

            h2 {
                text-align: center;
            }

            table {
                width: 100%;
                border-collapse: collapse;
                margin-top: 20px;
            }

            th, td {
                border: 1px solid black;
                padding: 10px;
                text-align: center;
            }

            th {
                background: #eee;
            }

            </style>

        </head>

        <body>

            <h2>
            Nirmalani Plantation
            </h2>

            <h3>
            Tea Collection Report
            </h3>

          <h3>
            Month:
            ${
              filterMonth
            }
            ${
              new Date(filterMonth + "-01")
                .toLocaleString(
                  "default",
                  {
                    month:"long"
                  }
                )
            }
          </h3>

            <table>

            <thead>

                <tr>
                <th>Name</th>
                <th>EPF</th>
                <th>Date</th>
                <th>KG</th>
                </tr>

            </thead>

            <tbody>

                ${tableRows}

                <tr>
                <td colspan="3">
                    <b>TOTAL KG</b>
                </td>

                <td>
                    <b>${total.toFixed(2)}</b>
                </td>
                </tr>

                ${
                  plantation === "nirmalani"
                    ? `
                      <tr>
                        <td colspan="3"><b>Fairyland Distribution</b></td>
                        <td><b>${fairylandKg.toFixed(2)}</b></td>
                      </tr>
                    `
                    : `
                      <tr>
                        <td colspan="3"><b>Semiland Distribution</b></td>
                        <td><b>${sawKg.toFixed(2)}</b></td>
                      </tr>
                      <tr>
                        <td colspan="3"><b>Nildiya Distribution</b></td>
                        <td><b>${nildiyaKg.toFixed(2)}</b></td>
                      </tr>
                    `
                }

                <tr>
                  <td colspan="3">
                    <b>Total Distributed</b>
                  </td>
                  <td>
                    <b>${totalDistributed.toFixed(2)}</b>
                  </td>
                </tr>

                <tr>
                  <td colspan="3">
                    <b>Remaining Stock</b>
                  </td>
                  <td>
                    <b>${remainingStock.toFixed(2)}</b>
                  </td>
                </tr>

            </tbody>

            </table>

            <h3>Tea Distribution Details</h3>

              <table>

                <thead>

                  <tr>
                    <th>Date</th>
                    <th>Company</th>
                    <th>KG</th>
                  </tr>

                </thead>

                <tbody>

                  ${distributionRows}

                </tbody>

              </table>

            <script>
            window.print();
            </script>

        </body>

        </html>
    `;

    const win = window.open("", "_blank");

    win.document.write(html);

    win.document.close();
    };

    const printWeeklyReport = () => {

  if (!weekStart || !weekEnd) {

    alert("Select week range");

    return;
  }

  const rows = data.filter((row) => {

    const current =
      new Date(row.date);

    return (
      current >= new Date(weekStart) &&
      current <= new Date(weekEnd)
    );
  });

  if (rows.length === 0) {

    alert("No records found");

    return;
  }

  let total = 0;

  const tableRows = rows.map((row) => {

    total += Number(row.kg);

    return `
      <tr>
        <td>${row.name}</td>
        <td>${row.epf_no}</td>
        <td>
          ${new Date(row.date)
            .toISOString()
            .split("T")[0]}
        </td>
        <td>${row.kg}</td>
      </tr>
    `;
  }).join("");

  const weeklyDistribution =
    distributionData.filter(row => {

      const d =
        new Date(row.distribution_date);

      return (
        d >= new Date(weekStart) &&
        d <= new Date(weekEnd)
      );
    });

  const distributionRows =
    weeklyDistribution.map(row => `
      <tr>
        <td>${row.distribution_date}</td>
        <td>${row.company}</td>
        <td>${row.kg}</td>
      </tr>
    `).join("");

  const html = `
    <html>

      <head>

        <title>
          Weekly Tea Report
        </title>

        <style>

          body{
            font-family: Arial;
            padding:20px;
          }

          h2{
            text-align:center;
          }

          table{
            width:100%;
            border-collapse: collapse;
            margin-top:20px;
          }

          th,td{
            border:1px solid black;
            padding:10px;
            text-align:center;
          }

          th{
            background:#eee;
          }

        </style>

      </head>

      <body>

        <h2>
          Nirmalani Plantation
        </h2>

        <h3>
          Weekly Tea Collection Report
        </h3>

        <p>
          From: ${weekStart}
          <br/>
          To: ${weekEnd}
        </p>

        <table>

          <thead>

            <tr>
              <th>Name</th>
              <th>EPF No</th>
              <th>Date</th>
              <th>KG Plucked</th>
            </tr>

          </thead>

          <tbody>

            ${tableRows}

            <tr>

              <td colspan="3">
                <b>Total KG</b>
              </td>

              <td>
                <b>${total.toFixed(2)}</b>
              </td>

            </tr>
            ${
  plantation === "nirmalani"
    ? `
      <tr>
        <td colspan="3"><b>Fairyland Distribution</b></td>
        <td><b>${fairylandKg.toFixed(2)}</b></td>
      </tr>
    `
    : `
      <tr>
        <td colspan="3"><b>SAW Distribution</b></td>
        <td><b>${sawKg.toFixed(2)}</b></td>
      </tr>
      <tr>
        <td colspan="3"><b>Nildiya Distribution</b></td>
        <td><b>${nildiyaKg.toFixed(2)}</b></td>
      </tr>
    `
}

            <tr>
              <td colspan="3">
                <b>Total Distributed</b>
              </td>
              <td>
                <b>${totalDistributed.toFixed(2)}</b>
              </td>
            </tr>

            <tr>
              <td colspan="3">
                <b>Remaining Stock</b>
              </td>
              <td>
                <b>${remainingStock.toFixed(2)}</b>
              </td>
            </tr>

          </tbody>

        </table>

        <h3>Tea Distribution Details</h3>

          <table>

            <thead>

              <tr>
                <th>Date</th>
                <th>Company</th>
                <th>KG</th>
              </tr>

            </thead>

            <tbody>

              ${distributionRows}

            </tbody>

          </table>
        <script>
          window.print();
        </script>

      </body>

    </html>
  `;

  const win = window.open("", "_blank");

  win.document.write(html);

  win.document.close();
};


const printDailyReport = () => {
  if (!dailyReportDate) {
    alert("Please select a date");
    return;
  }

  // Get collection records for the selected date
  const dailyRows = data.filter((row) => {
    const rowDate = String(row.date || "").split("T")[0];
    return rowDate === dailyReportDate;
  });

  if (dailyRows.length === 0) {
    alert("No tea collection records found for this date");
    return;
  }

  const total = dailyRows.reduce(
    (sum, row) => sum + Number(row.kg || 0),
    0
  );

  // Sort worker records alphabetically
  const sortedRows = [...dailyRows].sort((a, b) =>
    String(a.name || "").localeCompare(String(b.name || ""))
  );

  const tableRows = sortedRows.map((row, index) => `
    <tr>
      ${plantation === "ingurupaththala"
        ? `
          <td>${index + 1}</td>
          <td>${row.name || ""}</td>
          <td>${row.epf_no || ""}</td>
        `
        : ""
      }
      <td>${dailyReportDate}</td>
      <td>${Number(row.kg || 0).toFixed(2)}</td>
    </tr>
  `).join("");

  const isIngurupaththala = plantation === "ingurupaththala";

  const plantationName =
    isIngurupaththala
      ? "Ingurupaththala Plantation"
      : "Nirmalani Plantation";

  const html = `
    <html>
      <head>
        <title>Daily Tea Plucking Report</title>

        <style>
          body {
            font-family: Arial, sans-serif;
            padding: 30px;
          }

          h2, h3 {
            text-align: center;
          }

          .date {
            text-align: center;
            margin: 20px 0;
          }

          table {
            width: 100%;
            border-collapse: collapse;
            margin-top: 25px;
          }

          th, td {
            border: 1px solid #333;
            padding: 12px;
            text-align: center;
          }

          th {
            background: #e5e7eb;
          }

          .total {
            font-weight: bold;
            background: #f0fdf4;
          }

          @media print {
            body {
              padding: 10px;
            }
          }
        </style>
      </head>

      <body>
        <h2>${plantationName}</h2>

        <h3>Daily Tea Plucking Report</h3>

        <p class="date">
          <b>Date:</b> ${dailyReportDate}
        </p>

        <table>
          <thead>
            <tr>
              ${isIngurupaththala ? `
                <th>No.</th>
                <th>Worker Name</th>
                <th>EPF No.</th>
              ` : ""}
              <th>Date</th>
              <th>KG Plucked</th>
            </tr>
          </thead>

          <tbody>
            ${tableRows}

            <tr class="total">
              <td colspan="${isIngurupaththala ? 4 : 1}">
                TOTAL KG
              </td>
              <td>${total.toFixed(2)}</td>
            </tr>
          </tbody>
        </table>

        <script>
          window.onload = function() {
            window.print();
          };
        </script>
      </body>
    </html>
  `;

  const win = window.open("", "_blank");

  if (!win) {
    alert("Please allow pop-ups to print the report");
    return;
  }

  win.document.write(html);
  win.document.close();
};


  return (

    <Box
      sx={{
        p: { xs: 1, sm: 2, md: 3 },
        minHeight: "100vh",
        width: "100%",
        boxSizing: "border-box",
        overflowX: "hidden",
        background: "linear-gradient(135deg, #0f172a, #1e293b)"
      }}
    >

      {/* HEADER */}
      <Typography
        variant="h4"
        sx={{
          color: "#fff",
          fontWeight: 800,
          mb: 3
        }}
      >
        🍃 Tea Collection
      </Typography>

     {/* FORM */}
<Paper
  sx={{
    p: 3,
    mb: 4,
    borderRadius: 5,
    background: "rgba(255,255,255,0.05)"
  }}
>
  <Grid container spacing={2}>

    {/* INGURUPATHTHALA ONLY - WORKER */}
    {plantation === "ingurupaththala" && (
      <Grid item xs={12} md={3}>

        <FormControl fullWidth>

          <InputLabel sx={{ color: "#aaa" }}>
            Worker
          </InputLabel>

          <Select
            value={workerId}
            onChange={(e) => {

              const selectedValue = e.target.value;

              setWorkerId(selectedValue);

              const selected = workers.find(
                w => `${w.worker_type}-${w.id}` === selectedValue
              );

              setSelectedEpf(selected?.epf_no || "");

            }}
            sx={{
              color: "#fff",
              width: 250
            }}
          >

            <MenuItem value="">
              Select Worker
            </MenuItem>

            {workers.map((w) => (

              <MenuItem
                key={`${w.worker_type}-${w.id}`}
                value={`${w.worker_type}-${w.id}`}
              >
                {w.name} ({w.worker_type === "casual" ? "Casual Worker" : "Plantation Worker"})
              </MenuItem>

            ))}

          </Select>

        </FormControl>

      </Grid>
    )}

    {/* INGURUPATHTHALA ONLY - EPF */}
    {plantation === "ingurupaththala" && (
      <Grid item xs={12} md={2}>

        <TextField
          label="EPF"
          fullWidth
          value={selectedEpf}
          InputProps={{
            readOnly: true
          }}
          sx={{
            input: {
              color: "#fff"
            },
            label: {
              color: "#aaa"
            }
          }}
        />

      </Grid>
    )}

    {/* DATE */}
    <Grid
      item
      xs={12}
      md={plantation === "nirmalani" ? 4 : 2}
    >

      <TextField
        type="date"
        fullWidth
        value={date}
        onChange={(e) =>
          setDate(e.target.value)
        }
        sx={{
          input: {
            color: "#fff"
          }
        }}
      />

    </Grid>

    {/* KG */}
    <Grid
      item
      xs={12}
      md={plantation === "nirmalani" ? 4 : 2}
    >

      <TextField
        label="KG"
        type="number"
        fullWidth
        value={kg}
        onChange={(e) =>
          setKg(e.target.value)
        }
        sx={{
          input: {
            color: "#fff"
          },
          label: {
            color: "#aaa"
          }
        }}
      />

    </Grid>

    {/* SAVE BUTTON */}
    <Grid
      item
      xs={12}
      md={plantation === "nirmalani" ? 4 : 3}
    >

      <Button
        fullWidth
        onClick={saveTeaCollection}
        sx={{
          height: "100%",
          background:
            "linear-gradient(135deg,#22c55e,#4ade80)",
          color: "#000",
          borderRadius: 3,
          fontWeight: "bold"
        }}
      >
        Save
      </Button>

    </Grid>

  </Grid>
</Paper>

{(plantation === "ingurupaththala" || plantation === "nirmalani") && (
  <>

      <Paper sx={{
          p: 3,
          mb: 4,
          borderRadius: 5,
          background: "rgba(255,255,255,0.05)"
        }}
      >

        <Typography variant="h5"
        sx={{ mb: 2, fontWeight: "bold"}}>
          Tea Distribution
        </Typography>

        <Grid container spacing={2}>

          <Grid item xs={4}>
            <TextField
              type="date"
              fullWidth
              value={distributionDate}
              onChange={(e) => setDistributionDate(e.target.value)}
            />
          </Grid>

          <Grid item xs={4}>
            <Select
              fullWidth
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              displayEmpty
              sx={{ color: "#fff" }}
            >
              <MenuItem value="">
                Select Company
              </MenuItem>

              {plantation === "nirmalani" ? (
                <MenuItem value="Fairyland">
                  Fairyland
                </MenuItem>
              ) : (
                <>
                  {plantation === "nirmalani" ? (
                    <MenuItem value="Fairyland">Fairyland</MenuItem>
                  ) : (
                    <>
                      <MenuItem value="SAW">Semidal</MenuItem>
                      <MenuItem value="Nildiya">Nildiya</MenuItem>
                    </>
                  )}
                </>
              )}
            </Select>
          </Grid>

          <Grid item xs={4}>
            <TextField
              label="KG"
              type="number"
              fullWidth
              value={distributionKg}
              onChange={(e) => setDistributionKg(e.target.value)}
            />
          </Grid>

          <Grid item xs={3}>
            <Button
              fullWidth
              onClick={saveDistribution}
              sx={{
                height: "56px",
                background:
                  "linear-gradient(135deg,#22c55e,#4ade80)",
                color: "#000",
                fontWeight: "bold"
              }}
            >
              Save
            </Button>
          </Grid>

        </Grid>

      </Paper>
        </>
)}

      {plantation === "ingurupaththala" && (
        <>
      <Paper
        sx={{
          p: 3,
          mt: 2,
          mb: 2,
          borderRadius: 5,
          background: "rgba(255,255,255,0.05)"
        }}
      >

        {/* Distribution Filters */}
<Box
  sx={{
    display: "flex",
    gap: 2,
    flexWrap: "wrap",
    mb: 3
  }}
>
  <TextField
    label="Filter by Month"
    type="month"
    value={distributionFilterMonth}
    onChange={(e) => {
      setDistributionFilterMonth(e.target.value);
      setDistributionWeekStart("");
      setDistributionWeekEnd("");
    }}
    InputLabelProps={{ shrink: true }}
    sx={{ minWidth: 200 }}
  />

  <TextField
    label="Week Start"
    type="date"
    value={distributionWeekStart}
    onChange={(e) => {
      setDistributionWeekStart(e.target.value);
      setDistributionFilterMonth("");
    }}
    InputLabelProps={{ shrink: true }}
    sx={{ minWidth: 170 }}
  />

  <TextField
    label="Week End"
    type="date"
    value={distributionWeekEnd}
    onChange={(e) => {
      setDistributionWeekEnd(e.target.value);
      setDistributionFilterMonth("");
    }}
    InputLabelProps={{ shrink: true }}
    sx={{ minWidth: 170 }}
  />

  <Button
    variant="outlined"
    onClick={() => {
      setDistributionFilterMonth("");
      setDistributionWeekStart("");
      setDistributionWeekEnd("");
    }}
  >
    Clear Filters
  </Button>
</Box>

        <Typography
          variant="h6"
          sx={{
            color: "#fff",
            mb: 2,
            fontWeight: "bold"
          }}
        >
          Tea Distribution Summary
        </Typography>

        <Table>

          <TableHead>

            <TableRow>

              <TableCell sx={{ color:"#aaa" }}>
                Company
              </TableCell>

              <TableCell sx={{ color:"#aaa" }}>
                KG
              </TableCell>

            </TableRow>

          </TableHead>

          <TableBody>

            <TableRow>

              <TableCell sx={{ color:"#fff" }}>
                SAW
              </TableCell>

              <TableCell sx={{ color:"#22c55e" }}>
                {filteredSawKg.toFixed(2)}
              </TableCell>

            </TableRow>

            {plantation === "nirmalani" ? (
              <TableRow>
                <TableCell sx={{ color: "#fff" }}>
                  Fairyland
                </TableCell>
                <TableCell sx={{ color: "#22c55e" }}>
                  {filteredFairylandKg.toFixed(2)}
                </TableCell>
              </TableRow>
            ) : (
              <>
                <TableRow>
                  <TableCell sx={{ color: "#fff" }}>
                    Semidal
                  </TableCell>
                  <TableCell sx={{ color: "#22c55e" }}>
                    {filteredSawKg.toFixed(2)}
                  </TableCell>
                </TableRow>

                <TableRow>
                  <TableCell sx={{ color: "#fff" }}>
                    Nildiya
                  </TableCell>
                  <TableCell sx={{ color: "#22c55e" }}>
                    {filteredNildiyaKg.toFixed(2)}
                  </TableCell>
                </TableRow>
              </>
            )}

            <TableRow>

              <TableCell
                sx={{
                  color:"#fff",
                  fontWeight:"bold"
                }}
              >
                Total Distributed
              </TableCell>

              <TableCell
                sx={{
                  color:"#0ea5e9",
                  fontWeight:"bold"
                }}
              >
                {filteredTotalDistributed.toFixed(2)}
              </TableCell>

            </TableRow>

            <TableRow>

              <TableCell
                sx={{
                  color:"#fff",
                  fontWeight:"bold"
                }}
              >
                Remaining Stock
              </TableCell>

              <TableCell
                sx={{
                  color:"#facc15",
                  fontWeight:"bold"
                }}
              >
                {remainingStock.toFixed(2)}
              </TableCell>

            </TableRow>

          </TableBody>

                </Table>

        {/* INDIVIDUAL DISTRIBUTION RECORDS */}
        <Typography
          variant="h6"
          sx={{
            color: "#fff",
            mt: 4,
            mb: 2,
            fontWeight: "bold"
          }}
        >
          Distribution Records
        </Typography>

        <TableContainer sx={{ width: "100%", overflowX: "auto" }}>
          <Table sx={{ minWidth: 650 }}>

            <TableHead>
              <TableRow>
                <TableCell sx={{ color: "#aaa" }}>Date</TableCell>
                <TableCell sx={{ color: "#aaa" }}>Company</TableCell>
                <TableCell sx={{ color: "#aaa" }}>KG</TableCell>
                <TableCell sx={{ color: "#aaa" }}>Actions</TableCell>
              </TableRow>
            </TableHead>

            <TableBody>

              {filteredDistributionData.length === 0 ? (

                <TableRow>
                  <TableCell
                    colSpan={4}
                    sx={{ color: "#aaa", textAlign: "center", py: 3 }}
                  >
                    No distribution records found. Select a month or week to view records.
                  </TableCell>
                </TableRow>

              ) : (

                filteredDistributionData.map((row) => (

                  <TableRow key={row.id}>

                    <TableCell sx={{ color: "#fff" }}>
                      {editingDistributionId === row.id ? (
                        <TextField
                          type="date"
                          size="small"
                          value={editDistributionDate}
                          onChange={(e) =>
                            setEditDistributionDate(e.target.value)
                          }
                        />
                      ) : (
                        String(row.distribution_date).slice(0, 10)
                      )}
                    </TableCell>

                    <TableCell sx={{ color: "#fff" }}>
                      {editingDistributionId === row.id ? (
                        <Select
                          size="small"
                          fullWidth
                          value={editDistributionCompany}
                          onChange={(e) =>
                            setEditDistributionCompany(e.target.value)
                          }
                          sx={{ color: "#fff", minWidth: 120 }}
                        >
                          <MenuItem value="SAW">SAW</MenuItem>
                          <MenuItem value="Nildiya">Nildiya</MenuItem>
                        </Select>
                      ) : (
                        row.company
                      )}
                    </TableCell>

                    <TableCell sx={{ color: "#22c55e" }}>
                      {editingDistributionId === row.id ? (
                        <TextField
                          type="number"
                          size="small"
                          value={editDistributionKg}
                          onChange={(e) =>
                            setEditDistributionKg(e.target.value)
                          }
                        />
                      ) : (
                        Number(row.kg || 0).toFixed(2)
                      )}
                    </TableCell>

                    <TableCell>

                      {editingDistributionId === row.id ? (

                        <Box sx={{ display: "flex", gap: 1 }}>

                          <Button
                            size="small"
                            onClick={updateDistribution}
                            sx={{
                              background: "#22c55e",
                              color: "#000"
                            }}
                          >
                            Save
                          </Button>

                          <Button
                            size="small"
                            onClick={() => {
                              setEditingDistributionId(null);
                              setEditDistributionDate("");
                              setEditDistributionCompany("");
                              setEditDistributionKg("");
                            }}
                            sx={{
                              background: "#64748b",
                              color: "#fff"
                            }}
                          >
                            Cancel
                          </Button>

                        </Box>

                      ) : (

                        <Box sx={{ display: "flex", gap: 1 }}>

                          <Button
                            size="small"
                            onClick={() => handleEditDistribution(row)}
                            sx={{
                              background: "#facc15",
                              color: "#000"
                            }}
                          >
                            Edit
                          </Button>

                          <Button
                            size="small"
                            onClick={() => handleDeleteDistribution(row.id)}
                            sx={{
                              background: "#ef4444",
                              color: "#fff"
                            }}
                          >
                            Delete
                          </Button>

                        </Box>

                      )}

                    </TableCell>

                  </TableRow>

                ))

              )}

            </TableBody>

          </Table>
        </TableContainer>

      </Paper>

        </>
)}

      {/* TABLE */}
      <Paper
        sx={{
          p: 2,
          borderRadius: 5,
          background: "rgba(255,255,255,0.05)"
        }}
      >

        {/* FILTER */}
        <Box sx={{ mb: 2 }}>

          <TextField
            type="month"
            value={filterMonth}
            onChange={(e) => setFilterMonth(e.target.value)}
            InputLabelProps={{
              shrink: true
            }}
            helperText="Filter By Month"
            sx={{
              ml: 2,
              width: 180,

              input: {
                color: "#fff"
              },

              '& .MuiFormHelperText-root': {
                color: '#aaa'
              },

              '& input::-webkit-calendar-picker-indicator': {
                filter: 'invert(1)'
              }
            }}
          />

          <TextField
            type="date"
            value={weekStart}
            onChange={(e) =>
              setWeekStart(e.target.value)
            }
            helperText="Week Start"
            sx={{
              ml: 2,
              width: 180,

              input: {
                color: "#fff"
              },

              '& .MuiFormHelperText-root': {
                color: '#aaa'
              },

              '& input::-webkit-calendar-picker-indicator': {
                filter: 'invert(1)'
              }
            }}
          />

          <TextField
            type="date"
            value={weekEnd}
            onChange={(e) =>
              setWeekEnd(e.target.value)
            }
            helperText="Week End"
            sx={{
              ml: 2,
              width: 180,

              input: {
                color: "#fff"
              },

              '& .MuiFormHelperText-root': {
                color: '#aaa'
              },

              '& input::-webkit-calendar-picker-indicator': {
                filter: 'invert(1)'
              }
            }}
          />

        </Box>

                <TextField
          type="date"
          value={dailyReportDate}
          onChange={(e) => setDailyReportDate(e.target.value)}
          helperText="Daily Report Date"
          sx={{
            ml: 2,
            width: 200,
            input: {
              color: "#fff"
            },
            "& .MuiFormHelperText-root": {
              color: "#aaa"
            },
            "& input::-webkit-calendar-picker-indicator": {
              filter: "invert(1)"
            }
          }}
        />

        <Button
          onClick={printWeeklyReport}
          sx={{
            ml: 2,
            background: "#0ea5e9",
            color: "#fff",
            height: "56px",
            fontWeight: "bold"
          }}
        >
          Weekly Report
        </Button>

        <Button
          onClick={printMonthlyReport}
          sx={{
            ml: 2,
            background: "#22c55e",
            color: "#000",
            height: "56px",
            fontWeight: "bold"
          }}
        >
          Monthly Report
        </Button>

        <Button
          onClick={printDailyReport}
          sx={{
            ml: 2,
            background: "#a855f7",
            color: "#fff",
            height: "56px",
            fontWeight: "bold",
            "&:hover": {
              background: "#9333ea"
            }
          }}
        >
          Daily Report
        </Button>


        <TableContainer
          sx={{
            width: "100%",
            overflowX: "auto",
            borderRadius: 2
          }}
        >
          <Table sx={{ minWidth: 550 }}>

          <TableHead>

            <TableRow>

              {plantation === "ingurupaththala" && (
                <>
                  <TableCell>Name</TableCell>
                  <TableCell>EPF</TableCell>
                </>
              )}

              <TableCell sx={{ color: "#aaa" }}>
                Date
              </TableCell>

              <TableCell sx={{ color: "#aaa" }}>
                KG
              </TableCell>

              <TableCell sx={{ color: "#aaa" }}>
                Actions
              </TableCell>

            </TableRow>

          </TableHead>

          <TableBody>

            {data
              .filter(
                row =>
                  !filterMonth ||
                  row.date.substring(0, 7)
                    === filterMonth
              )
              .map((row) => (

                <TableRow key={row.id}>

                  {plantation === "ingurupaththala" && (
                    <>
                      <TableCell>{row.name}</TableCell>
                      <TableCell>{row.epf_no}</TableCell>
                    </>
                  )}

                  <TableCell
                    sx={{ color: "#fff" }}
                  >
                    {new Date(row.date)
                        .toISOString()
                        .split("T")[0]}
                  </TableCell>

                  <TableCell
                    sx={{ color: "#22c55e" }}
                    >

                    {editingId === row.id ? (

                        <Box
                        sx={{
                            display: "flex",
                            gap: 1
                        }}
                        >

                        <TextField
                            size="small"
                            type="number"
                            value={editKg}
                            onChange={(e) =>
                            setEditKg(e.target.value)
                            }
                            sx={{
                            width: 100,
                            input: {
                                color: "#fff"
                            }
                            }}
                        />

                        <Button
                            onClick={() =>
                            updateKg(row.id)
                            }
                            sx={{
                            background: "#22c55e",
                            color: "#000"
                            }}
                        >
                            Save
                        </Button>

                        </Box>

                    ) : (

                        row.kg

                    )}

                    </TableCell>

                  <TableCell>

                    {/* EDIT */}
                    <Button
                        onClick={() => {

                        setEditingId(row.id);

                        setEditKg(row.kg);
                        }}
                        sx={{
                        background: "#facc15",
                        color: "#000",
                        mr: 1
                        }}
                    >
                        Edit
                    </Button>

                    {/* DELETE */}
                    <Button
                        onClick={() =>
                        deleteCollection(row.id)
                        }
                        sx={{
                        background: "#ef4444",
                        color: "#fff"
                        }}
                    >
                        Delete
                    </Button>

                    </TableCell>

                </TableRow>
              ))}

            {/* TOTAL */}
            <TableRow>

              <TableCell
                colSpan={plantation === "ingurupaththala" ? 3 : 1}
                sx={{
                  color: "#fff",
                  fontWeight: "bold",
                  textAlign: "right"
                }}
              >
                TOTAL KG
              </TableCell>

              <TableCell
                sx={{
                  color: "#22c55e",
                  fontWeight: "bold"
                }}
              >
                {totalKg.toFixed(2)}
              </TableCell>

              {plantation === "ingurupaththala" && (
                <TableCell />
              )}

            </TableRow>

          </TableBody>

          </Table>
        </TableContainer>

      </Paper>

    </Box>
  );
}