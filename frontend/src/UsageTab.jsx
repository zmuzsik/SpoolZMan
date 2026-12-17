import React, { useState, useEffect } from 'react';

function UsageTab() {
  const [spools, setSpools] = useState([]);
  const [selectedSpool, setSelectedSpool] = useState('');
  const [gramsUsed, setGramsUsed] = useState('');
  const [note, setNote] = useState('');
  const [message, setMessage] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [flowCompensationValue, setFlowCompensationValue] = useState(1.5); // default compensation (g) pre-filled when a row's checkbox is ticked

  // first=true: compensation ticked and pre-filled with the default (first filament of a print)
  const newEntry = (first = false) => ({ id: Date.now() + Math.random(), spoolId: '', weight: '', dropdownOpen: false, compensate: first, compensation: first ? String(flowCompensationValue) : '' });

  // Multi-filament entry state
  const [filamentEntries, setFilamentEntries] = useState([newEntry(true)]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Print job grouping state
  const [expandedJobs, setExpandedJobs] = useState(new Set());

  // Print history state (paginated server-side by print job)
  const [jobs, setJobs] = useState([]);
  const [totalJobs, setTotalJobs] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(null); // starts at the printJobsPerPage setting; the dropdown overrides it for this visit only
  const PAGE_SIZE_OPTIONS = [10, 25, 50, 100, 0]; // 0 = all

  const fetchJobs = async () => {
    try {
      const res = await fetch(`/api/print-jobs?page=${page}&page_size=${pageSize}`);
      if (res.ok) {
        const data = await res.json();
        setJobs(data.jobs);
        setTotalJobs(data.total);
        setTotalPages(data.pages);
        if (data.page !== page) setPage(data.page); // server clamps out-of-range pages
      }
    } catch (err) {
      console.error('Error fetching print jobs:', err);
    }
  };

  useEffect(() => {
    fetch(`/api/config`)
      .then(res => {
        if (!res.ok) throw new Error('Failed to fetch config');
        return res.json();
      })
      .then(data => {
        setPageSize(data.printJobsPerPage ?? 25);
        if (data.flowCompensationValue !== undefined) {
          setFlowCompensationValue(data.flowCompensationValue);
          setFilamentEntries(prev => prev.map((e, i) => i === 0 && e.compensate ? { ...e, compensation: String(data.flowCompensationValue) } : e));
        }
      })
      .catch(err => {
        setMessage('Error loading config: ' + err.message);
        setPageSize(prev => prev ?? 25);
        console.error('Config fetch error:', err);
      });
  }, []);

  useEffect(() => {
    fetch(`/api/spools?allow_archived=true`)
      .then(res => {
        if (!res.ok) throw new Error('Failed to fetch spools');
        return res.json();
      })
      .then(data => setSpools(Array.isArray(data) ? data : data.results || []))
      .catch(err => {
        setMessage('Error loading spools: ' + err.message);
        console.error('Spools fetch error:', err);
      });
  }, [message, refreshTrigger]);

  useEffect(() => {
    if (pageSize !== null) fetchJobs();
  }, [page, pageSize, refreshTrigger]);

  // Helper functions for multi-filament entry
  const addFilamentEntry = () => {
    setFilamentEntries([...filamentEntries, newEntry()]);
  };

  const removeFilamentEntry = (id) => {
    if (filamentEntries.length > 1) {
      setFilamentEntries(filamentEntries.filter(entry => entry.id !== id));
    }
  };

  const updateFilamentEntry = (id, field, value) => {
    setFilamentEntries(filamentEntries.map(entry =>
      entry.id === id ? { ...entry, [field]: value } : entry
    ));
  };

  const toggleCompensation = (id, checked) => {
    setFilamentEntries(filamentEntries.map(entry =>
      entry.id === id
        ? { ...entry, compensate: checked, compensation: checked ? String(flowCompensationValue) : '' }
        : entry
    ));
  };

  const entryCompensation = (entry) =>
    entry.compensate ? (parseFloat(entry.compensation) || 0) : 0;

  const toggleDropdown = (id) => {
    setFilamentEntries(filamentEntries.map(entry =>
      entry.id === id ? { ...entry, dropdownOpen: !entry.dropdownOpen } : { ...entry, dropdownOpen: false }
    ));
  };

  const selectSpool = (entryId, spoolId) => {
    setFilamentEntries(filamentEntries.map(entry =>
      entry.id === entryId ? { ...entry, spoolId: spoolId.toString(), dropdownOpen: false } : entry
    ));
  };

  const handleUsage = async (e) => {
    e.preventDefault();

    // Validate that we have at least one valid entry
    const validEntries = filamentEntries.filter(entry => entry.spoolId && entry.weight);
    if (validEntries.length === 0) {
      setMessage('Please add at least one filament with spool and weight');
      return;
    }

    setIsSubmitting(true);
    const results = {
      succeeded: [],
      failed: [],
      emptied: []
    };

    try {
      // Submit each filament entry sequentially
      for (const entry of validEntries) {
        const baseWeight = parseFloat(entry.weight);
        const compensation = entryCompensation(entry);
        const finalWeight = (baseWeight + compensation).toFixed(1);

        const spool = spools.find(s => s.id === parseInt(entry.spoolId));
        const spoolName = spool?.filament?.name || `Spool ${entry.spoolId}`;

        try {
          const res = await fetch(`/api/usage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              spool_id: entry.spoolId,
              weight: finalWeight,
              note: note
            })
          });

          if (!res.ok) {
            const errorData = await res.json();
            throw new Error(errorData.error || 'Failed to register usage');
          }

          const data = await res.json();

          if (data.success) {
            results.succeeded.push({
              name: spoolName,
              weight: finalWeight,
              baseWeight: baseWeight,
              compensation: compensation
            });

            if (data.wasEmptied) {
              results.emptied.push(spoolName);
            }
          } else {
            results.failed.push({
              name: spoolName,
              error: data.error || 'Unknown error'
            });
          }
        } catch (err) {
          results.failed.push({
            name: spoolName,
            error: err.message
          });
        }
      }

      // Build detailed message
      let messageLines = [];

      if (results.succeeded.length > 0) {
        const totalWeight = results.succeeded.reduce((sum, r) => sum + parseFloat(r.weight), 0);
        const totalCompensation = results.succeeded.reduce((sum, r) => sum + r.compensation, 0);
        const compensationText = totalCompensation > 0
          ? ` (includes ${totalCompensation.toFixed(1)}g compensation)`
          : '';
        messageLines.push(`✓ Successfully recorded ${results.succeeded.length} filament(s) - Total: ${totalWeight.toFixed(1)}g${compensationText}`);

        if (results.emptied.length > 0) {
          messageLines.push(`⚠ Spool(s) emptied: ${results.emptied.join(', ')}`);
        }
      }

      if (results.failed.length > 0) {
        messageLines.push(`✗ Failed to record ${results.failed.length} filament(s):`);
        results.failed.forEach(f => {
          messageLines.push(`  • ${f.name}: ${f.error}`);
        });
      }

      setMessage(messageLines.join('\n'));

      // Reset form if all succeeded
      if (results.failed.length === 0) {
        setNote('');
        setFilamentEntries([newEntry(true)]);
        setPage(1);
        setRefreshTrigger(prev => prev + 1);
      }

    } catch (err) {
      setMessage(`Error: ${err.message}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (!event.target.closest('.custom-select')) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const toggleJobExpansion = (jobKey) => {
    setExpandedJobs(prev => {
      const newSet = new Set(prev);
      if (newSet.has(jobKey)) {
        newSet.delete(jobKey);
      } else {
        newSet.add(jobKey);
      }
      return newSet;
    });
  };

  const pageSizeOptions = [...new Set([...PAGE_SIZE_OPTIONS, ...(pageSize === null ? [] : [pageSize])])].sort((x, y) => (x || Infinity) - (y || Infinity));
  const pagerBtn = (disabled) => ({
    background: 'transparent',
    color: disabled ? '#555' : '#4a9eff',
    border: `1px solid ${disabled ? '#444' : '#4a9eff'}`,
    borderRadius: '6px',
    padding: '6px 10px',
    cursor: disabled ? 'not-allowed' : 'pointer',
    fontSize: '12px'
  });

  return (
    <div style={{ display: 'flex', minHeight: '100vh', gap: '0', width: '100%' }}>
      {/* Main Content Area - Now takes more space */}
      <div className="usage-main" style={{ flex: 1, minWidth: 0 }}>
        <div className="container" style={{ width: '100%', padding: '0' }}>
          <div style={{
            marginBottom: '24px',
            padding: '20px',
            backgroundColor: '#1e1e1e',
            borderRadius: '8px',
            border: '1px solid #444'
          }}>
            <h2 style={{ marginTop: 0, marginBottom: '20px', fontSize: '18px', color: '#ff9800' }}>Record Print Job</h2>

            <form onSubmit={handleUsage}>
              {/* Print Job Note */}
              <div style={{ marginBottom: '24px' }}>
                <label style={{ display: 'block', marginBottom: '8px', fontSize: '14px', color: '#b0b0b0' }}>
                  Print Job Note
                </label>
                <input
                  type="text"
                  placeholder="e.g., Dynamic Red Packet: Taking the Lead"
                  value={note}
                  onChange={e => setNote(e.target.value)}
                  style={{
                    width: '100%',
                    backgroundColor: '#2a2a2a',
                    color: '#fff',
                    border: '1px solid #444',
                    borderRadius: '6px',
                    padding: '10px 12px',
                    fontSize: '14px',
                    boxSizing: 'border-box'
                  }}
                />
              </div>

              {/* Filaments Section */}
              <div style={{ marginBottom: '20px' }}>
                <h3 style={{ fontSize: '16px', marginBottom: '16px', color: '#fff' }}>Filaments Used</h3>

                {filamentEntries.map((entry, index) => {
                  const selectedSpool = entry.spoolId ? spools.find(s => s.id === parseInt(entry.spoolId)) : null;

                  return (
                    <div key={entry.id} className="usage-row" style={{
                      display: 'grid',
                      alignItems: 'center',
                      gap: '12px',
                      marginBottom: '12px',
                      padding: '12px',
                      backgroundColor: '#2a2a2a',
                      borderRadius: '8px',
                      border: '1px solid #3a3a3a'
                    }}>
                      {/* Custom Spool Dropdown */}
                      <div className="ur-spool" style={{ position: 'relative' }}>
                        <div
                          onClick={() => toggleDropdown(entry.id)}
                          style={{
                            padding: '10px 12px',
                            backgroundColor: '#1e1e1e',
                            border: '1px solid #444',
                            borderRadius: '6px',
                            color: '#e0e0e0',
                            fontSize: '14px',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: '8px'
                          }}
                        >
                          {selectedSpool ? (
                            <>
                              {selectedSpool.filament?.color_hex ? (
                                <span style={{
                                  display: 'inline-block',
                                  width: '12px',
                                  height: '12px',
                                  borderRadius: '50%',
                                  backgroundColor: `#${selectedSpool.filament.color_hex}`,
                                  border: '1px solid #666',
                                  flexShrink: 0
                                }} />
                              ) : selectedSpool.filament?.multi_color_hexes ? (
                                <span style={{
                                  display: 'inline-block',
                                  width: '12px',
                                  height: '12px',
                                  borderRadius: '50%',
                                  background: `linear-gradient(${selectedSpool.filament.multi_color_direction === 'longitudinal' ? '0deg' : '90deg'}, ${selectedSpool.filament.multi_color_hexes.split(',').map(color => `#${color.trim()}`).join(', ')})`,
                                  border: '1px solid #666',
                                  flexShrink: 0
                                }} />
                              ) : null}
                              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {selectedSpool.filament?.name || selectedSpool.id}
                                {selectedSpool.filament?.material ? ` (${selectedSpool.filament.material})` : ''}
                              </span>
                            </>
                          ) : (
                            <span>Select filament...</span>
                          )}
                        </div>

                        {entry.dropdownOpen && (
                          <div style={{
                            position: 'absolute',
                            top: '100%',
                            left: 0,
                            right: 0,
                            maxHeight: '300px',
                            overflowY: 'auto',
                            backgroundColor: '#1e1e1e',
                            border: '1px solid #444',
                            borderRadius: '6px',
                            marginTop: '4px',
                            zIndex: 1000,
                            boxShadow: '0 4px 12px rgba(0,0,0,0.3)'
                          }}>
                            {spools.filter(s => !s.archived).map(spool => (
                              <div
                                key={spool.id}
                                onClick={() => selectSpool(entry.id, spool.id)}
                                style={{
                                  padding: '8px 12px',
                                  cursor: 'pointer',
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '8px',
                                  backgroundColor: parseInt(entry.spoolId) === spool.id ? '#2d2d2d' : '#1e1e1e'
                                }}
                                onMouseEnter={(e) => e.currentTarget.style.backgroundColor = '#2d2d2d'}
                                onMouseLeave={(e) => e.currentTarget.style.backgroundColor = parseInt(entry.spoolId) === spool.id ? '#2d2d2d' : '#1e1e1e'}
                              >
                                {spool.filament?.color_hex ? (
                                  <span style={{
                                    display: 'inline-block',
                                    width: '12px',
                                    height: '12px',
                                    borderRadius: '50%',
                                    backgroundColor: `#${spool.filament.color_hex}`,
                                    border: '1px solid #666',
                                    flexShrink: 0
                                  }} />
                                ) : spool.filament?.multi_color_hexes ? (
                                  <span style={{
                                    display: 'inline-block',
                                    width: '12px',
                                    height: '12px',
                                    borderRadius: '50%',
                                    background: `linear-gradient(${spool.filament.multi_color_direction === 'longitudinal' ? '0deg' : '90deg'}, ${spool.filament.multi_color_hexes.split(',').map(color => `#${color.trim()}`).join(', ')})`,
                                    border: '1px solid #666',
                                    flexShrink: 0
                                  }} />
                                ) : null}
                                <span>
                                  {spool.filament?.name || spool.id}
                                  {spool.filament?.material ? ` (${spool.filament.material})` : ''}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Weight Input */}
                      <div className="ur-weight" style={{ position: 'relative' }}>
                        <input
                          type="number"
                          min="0"
                          step="0.1"
                          placeholder="0.0"
                          value={entry.weight}
                          onChange={e => updateFilamentEntry(entry.id, 'weight', e.target.value)}
                          style={{
                            width: '100%',
                            padding: '10px 30px 10px 12px',
                            backgroundColor: '#1e1e1e',
                            border: '1px solid #444',
                            borderRadius: '6px',
                            color: '#e0e0e0',
                            fontSize: '14px',
                            textAlign: 'right',
                            boxSizing: 'border-box'
                          }}
                        />
                        <span style={{
                          position: 'absolute',
                          right: '12px',
                          top: '50%',
                          transform: 'translateY(-50%)',
                          color: '#666',
                          pointerEvents: 'none',
                          fontSize: '14px'
                        }}>g</span>
                      </div>

                      {/* Per-filament compensation */}
                      <div className="ur-check" style={{ display: 'flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap' }}>
                        <input
                          type="checkbox"
                          id={`comp-${entry.id}`}
                          checked={entry.compensate}
                          onChange={e => toggleCompensation(entry.id, e.target.checked)}
                          style={{ width: '18px', height: '18px', cursor: 'pointer', accentColor: '#ff9800' }}
                        />
                        <label htmlFor={`comp-${entry.id}`} style={{ margin: 0, cursor: 'pointer', fontSize: '13px', color: '#b0b0b0' }}>
                          Flow comp
                        </label>
                      </div>
                      <div className="ur-comp" style={{ position: 'relative' }}>
                          <input
                            type="number"
                            min="0"
                            step="0.1"
                            placeholder="0.0"
                            disabled={!entry.compensate}
                            value={entry.compensation}
                            onChange={e => updateFilamentEntry(entry.id, 'compensation', e.target.value)}
                            style={{
                              width: '100%',
                              padding: '10px 26px 10px 10px',
                              backgroundColor: '#1e1e1e',
                              border: '1px solid #444',
                              borderRadius: '6px',
                              color: entry.compensate ? '#e0e0e0' : '#555',
                              fontSize: '14px',
                              textAlign: 'right',
                              boxSizing: 'border-box'
                            }}
                          />
                          <span style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', color: '#666', pointerEvents: 'none', fontSize: '13px' }}>g</span>
                      </div>

                      {/* Remove Button */}
                      <button
                        type="button"
                        className="ur-remove"
                        onClick={() => removeFilamentEntry(entry.id)}
                        disabled={filamentEntries.length === 1}
                        title="Remove"
                        style={{
                          background: 'transparent',
                          color: filamentEntries.length === 1 ? '#444' : '#ff6b6b',
                          border: '1px solid #444',
                          borderRadius: '6px',
                          width: '36px',
                          height: '36px',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: filamentEntries.length === 1 ? 'not-allowed' : 'pointer',
                          fontSize: '20px',
                          fontWeight: 'bold'
                        }}
                      >
                        ×
                      </button>
                    </div>
                  );
                })}

                {/* Add Filament Button */}
                <button
                  type="button"
                  onClick={addFilamentEntry}
                  style={{
                    width: '100%',
                    padding: '10px 16px',
                    background: 'transparent',
                    color: '#4a9eff',
                    border: '1px dashed #4a9eff',
                    borderRadius: '6px',
                    fontSize: '14px',
                    fontWeight: '500',
                    cursor: 'pointer',
                    marginBottom: '16px'
                  }}
                >
                  + Add Another Filament
                </button>

                {/* Total Weight Display */}
                {filamentEntries.some(e => e.weight && e.compensate) && (
                  <p style={{
                    fontSize: '12px',
                    color: '#888',
                    marginTop: '8px',
                    marginLeft: '12px',
                    marginBottom: 0
                  }}>
                    Total with compensation: {
                      filamentEntries
                        .filter(e => e.weight)
                        .reduce((sum, e) => sum + parseFloat(e.weight) + entryCompensation(e), 0)
                        .toFixed(1)
                    }g
                  </p>
                )}
              </div>

              {/* Submit Button */}
              <button
                type="submit"
                disabled={isSubmitting}
                style={{
                  width: '100%',
                  padding: '12px',
                  backgroundColor: isSubmitting ? '#3a3a3a' : '#ff9800',
                  color: isSubmitting ? '#666' : '#000',
                  border: 'none',
                  borderRadius: '6px',
                  fontSize: '15px',
                  fontWeight: '600',
                  cursor: isSubmitting ? 'not-allowed' : 'pointer'
                }}
              >
                {isSubmitting ? 'Recording...' : 'Record Usage'}
              </button>
            </form>
          </div>

          {message && (
            <div style={{
              marginBottom: '24px',
              padding: '12px',
              backgroundColor: message.includes('✗') ? '#3a1f1f' : '#1f3a1f',
              border: `1px solid ${message.includes('✗') ? '#ff6b6b' : '#4caf50'}`,
              borderRadius: '6px',
              whiteSpace: 'pre-line',
              fontFamily: 'monospace',
              fontSize: '13px',
              color: message.includes('✗') ? '#ff9999' : '#90ee90'
            }}>
              {message}
            </div>
          )}

          <div style={{ display: 'flex', gap: '20px' }}>
            <div style={{ flex: '1', minWidth: '0' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <h2>Print History</h2>
                <label style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '8px', fontSize: '14px', color: '#b0b0b0' }}>
                  Jobs per page
                  <select
                    value={pageSize ?? 25}
                    onChange={e => { setPageSize(parseInt(e.target.value, 10)); setPage(1); }}
                    style={{ backgroundColor: '#1e1e1e', color: '#e0e0e0', border: '1px solid #444', borderRadius: '6px', padding: '6px 8px', fontSize: '14px', width: 'auto' }}
                  >
                    {pageSizeOptions.map(n => <option key={n} value={n}>{n === 0 ? 'All' : n}</option>)}
                  </select>
                </label>
              </div>
              <div className="table-scroll">
              <table style={{
                width: '100%',
                minWidth: '640px',
                borderCollapse: 'collapse',
                backgroundColor: '#1e1e1e'
              }}>
                <thead>
                  <tr style={{ backgroundColor: '#2d2d2d' }}>
                    <th style={{ textAlign: 'left', padding: '12px', whiteSpace: 'nowrap' }}>Date</th>
                    <th style={{ textAlign: 'left', padding: '8px' }}>Color</th>
                    <th style={{ textAlign: 'left', padding: '8px' }}>Filament</th>
                    <th className="hide-sm" style={{ textAlign: 'left', padding: '8px' }}>Material</th>
                    <th className="hide-sm" style={{ textAlign: 'left', padding: '8px' }}>Vendor</th>
                    <th style={{ textAlign: 'right', padding: '8px' }}>Weight (g)</th>
                    <th style={{ textAlign: 'right', padding: '8px' }}>Cost</th>
                    <th style={{ textAlign: 'left', padding: '8px', minWidth: '160px' }}>Note</th>
                  </tr>
                </thead>
                <tbody>
                  {jobs.map(job => {
                    const isExpanded = expandedJobs.has(job.jobKey);
                    const isMultiFilament = job.entries.length > 1;

                    return (
                      <React.Fragment key={job.jobKey}>
                        {/* Main job row */}
                        <tr
                          style={{
                            borderTop: '1px solid #444',
                            backgroundColor: isExpanded ? '#2a2a2a' : 'transparent',
                            cursor: isMultiFilament ? 'pointer' : 'default'
                          }}
                          onClick={() => isMultiFilament && toggleJobExpansion(job.jobKey)}
                        >
                          <td style={{ padding: '8px', fontSize: '14px', whiteSpace: 'nowrap' }}>
                            {new Date(job.date).toLocaleDateString("en-SG")}
                          </td>
                          <td style={{ padding: '8px' }}>
                            {isMultiFilament ? (
                              <div style={{ display: 'flex', gap: '2px' }}>
                                {job.entries.slice(0, 5).map((entry, idx) => (
                                  <span key={idx}>
                                    {entry.spool?.color_hex ? (
                                      <span style={{
                                        display: 'inline-block',
                                        width: '16px',
                                        height: '16px',
                                        borderRadius: '50%',
                                        backgroundColor: `#${entry.spool.color_hex}`,
                                        border: '1px solid #666'
                                      }} />
                                    ) : entry.spool?.multi_color_hexes ? (
                                      <span style={{
                                        display: 'inline-block',
                                        width: '16px',
                                        height: '16px',
                                        borderRadius: '50%',
                                        background: `linear-gradient(${entry.spool.multi_color_direction === 'longitudinal' ? '0deg' : '90deg'}, ${entry.spool.multi_color_hexes.split(',').map(color => `#${color.trim()}`).join(', ')})`,
                                        border: '1px solid #666'
                                      }} />
                                    ) : null}
                                  </span>
                                ))}
                                {job.entries.length > 5 && (
                                  <span style={{ fontSize: '12px', color: '#999', marginLeft: '4px' }}>
                                    +{job.entries.length - 5}
                                  </span>
                                )}
                              </div>
                            ) : (
                              job.entries[0].spool?.color_hex ? (
                                <span style={{
                                  display: 'inline-block',
                                  width: '16px',
                                  height: '16px',
                                  borderRadius: '50%',
                                  backgroundColor: `#${job.entries[0].spool.color_hex}`,
                                  border: '1px solid #666'
                                }} />
                              ) : job.entries[0].spool?.multi_color_hexes ? (
                                <span style={{
                                  display: 'inline-block',
                                  width: '16px',
                                  height: '16px',
                                  borderRadius: '50%',
                                  background: `linear-gradient(${job.entries[0].spool.multi_color_direction === 'longitudinal' ? '0deg' : '90deg'}, ${job.entries[0].spool.multi_color_hexes.split(',').map(color => `#${color.trim()}`).join(', ')})`,
                                  border: '1px solid #666'
                                }} />
                              ) : null
                            )}
                          </td>
                          <td style={{ padding: '8px' }}>
                            {isMultiFilament ? (
                              (() => {
                                // Check if all filaments are the same
                                const allSameFilament = job.entries.every(e =>
                                  e.spool?.name === job.entries[0].spool?.name
                                );
                                return allSameFilament ?
                                  (job.entries[0].spool?.name || 'Unknown') :
                                  <span style={{ color: '#999', fontSize: '14px' }}>
                                    {job.entries.length} filaments
                                  </span>;
                              })()
                            ) : (
                              job.entries[0].spool?.name || 'Unknown'
                            )}
                          </td>
                          <td className="hide-sm" style={{ padding: '8px' }}>
                            {(() => {
                              const materials = [...new Set(job.entries.map(entry => entry.spool?.material || 'Unknown'))];
                              return materials.length === 1
                                ? materials[0]
                                : <span style={{ color: '#999', fontSize: '14px' }}>{materials.join(' + ')}</span>;
                            })()}
                          </td>
                          <td className="hide-sm" style={{ padding: '8px' }}>
                            {isMultiFilament ? (
                              (() => {
                                // Check if all vendors are the same
                                const allSameVendor = job.entries.every(e =>
                                  e.spool?.vendor === job.entries[0].spool?.vendor
                                );
                                return allSameVendor ?
                                  (job.entries[0].spool?.vendor || 'Unknown') :
                                  <span style={{ color: '#999', fontSize: '14px' }}>Multiple</span>;
                              })()
                            ) : (
                              job.entries[0].spool?.vendor || 'Unknown'
                            )}
                          </td>
                          <td style={{ textAlign: 'right', padding: '8px', fontWeight: 'bold', color: '#ff9800' }}>
                            {job.totalWeight.toFixed(1)}
                            {isMultiFilament && (
                              <span style={{
                                marginLeft: '8px',
                                fontSize: '12px',
                                color: '#4a9eff'
                              }}>
                                {isExpanded ? '▼' : '▶'}
                              </span>
                            )}
                          </td>
                          <td style={{ textAlign: 'right', padding: '8px', color: '#4caf50' }}>
                            ${job.totalCost.toFixed(2)}
                          </td>
                          <td style={{ padding: '8px', fontSize: '14px', fontStyle: 'italic', color: '#ccc' }}>
                            {job.note || '-'}
                          </td>
                        </tr>

                        {/* Expanded detail rows */}
                        {isExpanded && job.entries.map((entry, idx) => (
                          <tr
                            key={`${job.jobKey}-${idx}`}
                            style={{
                              borderTop: '1px solid #333',
                              backgroundColor: '#252525'
                            }}
                          >
                            <td style={{ padding: '8px 8px 8px 24px', fontSize: '13px', color: '#999' }}>
                              └─
                            </td>
                            <td style={{ padding: '8px' }}>
                              {entry.spool?.color_hex ? (
                                <span style={{
                                  display: 'inline-block',
                                  width: '14px',
                                  height: '14px',
                                  borderRadius: '50%',
                                  backgroundColor: `#${entry.spool.color_hex}`,
                                  border: '1px solid #666'
                                }} />
                              ) : entry.spool?.multi_color_hexes ? (
                                <span style={{
                                  display: 'inline-block',
                                  width: '14px',
                                  height: '14px',
                                  borderRadius: '50%',
                                  background: `linear-gradient(${entry.spool.multi_color_direction === 'longitudinal' ? '0deg' : '90deg'}, ${entry.spool.multi_color_hexes.split(',').map(color => `#${color.trim()}`).join(', ')})`,
                                  border: '1px solid #666'
                                }} />
                              ) : null}
                            </td>
                            <td style={{ padding: '8px', fontSize: '13px' }}>
                              {entry.spool?.name || 'Unknown'}
                            </td>
                            <td className="hide-sm" style={{ padding: '8px', fontSize: '13px' }}>
                              {entry.spool?.material || 'Unknown'}
                            </td>
                            <td className="hide-sm" style={{ padding: '8px', fontSize: '13px' }}>
                              {entry.spool?.vendor || 'Unknown'}
                            </td>
                            <td style={{ textAlign: 'right', padding: '8px', fontSize: '13px', color: '#ff9800' }}>
                              {entry.weight}
                            </td>
                            <td style={{ textAlign: 'right', padding: '8px', fontSize: '13px', color: '#4caf50' }}>
                              ${entry.cost || 'N/A'}
                            </td>
                            <td style={{ padding: '8px' }}></td>
                          </tr>
                        ))}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
              </div>
              {totalJobs === 0 && (
                <div style={{ textAlign: 'center', color: '#999', padding: '40px' }}>
                  No print history found
                </div>
              )}
              {totalJobs > 0 && (
                <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', flexWrap: 'wrap', gap: '12px', padding: '16px' }}>
                  <button disabled={page <= 1} onClick={() => setPage(1)} style={pagerBtn(page <= 1)}>«</button>
                  <button disabled={page <= 1} onClick={() => setPage(p => p - 1)} style={pagerBtn(page <= 1)}>Prev</button>
                  <span style={{ fontSize: '13px', color: '#999' }}>
                    Page {page} of {totalPages} · {totalJobs} print jobs
                  </span>
                  <button disabled={page >= totalPages} onClick={() => setPage(p => p + 1)} style={pagerBtn(page >= totalPages)}>Next</button>
                  <button disabled={page >= totalPages} onClick={() => setPage(totalPages)} style={pagerBtn(page >= totalPages)}>»</button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>

  );

}

export default UsageTab;